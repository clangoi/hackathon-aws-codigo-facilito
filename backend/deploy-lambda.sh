#!/usr/bin/env bash
# Deploys the backend to AWS Lambda with a public Function URL.
# Safe to run again: it creates what is missing and updates the code and settings.
#
#   AWS_PROFILE=rekognition-dev AWS_REGION=us-east-2 ./deploy-lambda.sh
#
# What it creates (all in AWS_REGION):
#   - IAM role "resguardo-api-role": CloudWatch logs + rekognition:DetectFaces/CompareFaces only.
#   - Lambda function "resguardo-api" (Python 3.12), with no reserved concurrency by default.
#   - A public Function URL (no sign-in), with CORS handled by the FastAPI app.
#   - DynamoDB table "resguardo-stats" (on demand): a daily count of Rekognition calls
#     (DAILY_LIMIT). Only numbers: no images, no IPs.
set -euo pipefail

FUNCTION="${FUNCTION:-resguardo-api}"
ROLE="${ROLE:-resguardo-api-role}"
STATS_TABLE="${STATS_TABLE:-resguardo-stats}"   # daily count of Rekognition calls
DAILY_LIMIT="${DAILY_LIMIT:-2000}"               # max Rekognition calls per day (bounds the cost of abuse)
REGION="${AWS_REGION:?Set AWS_REGION, e.g. us-east-2}"
ALLOWED_ORIGINS="${ALLOWED_ORIGINS:-http://localhost:8765,http://127.0.0.1:8765}"
ALLOWED_ORIGIN_REGEX="${ALLOWED_ORIGIN_REGEX:-https://([a-z0-9-]+--)?resguardo\\.amplify\\.app}"
MAX_CONCURRENCY="${MAX_CONCURRENCY:-}"   # optional cap on simultaneous requests (limits cost)

HERE="$(cd "$(dirname "$0")" && pwd)"
BUILD="$HERE/.build"
ZIP="$HERE/.build/lambda.zip"
aws_() { aws --region "$REGION" "$@"; }

echo "→ Account: $(aws_ sts get-caller-identity --query Account --output text), region $REGION"

# ---------- IAM role ----------
if ! ROLE_ARN=$(aws_ iam get-role --role-name "$ROLE" --query Role.Arn --output text 2>/dev/null); then
  echo "→ Creating IAM role $ROLE"
  ROLE_ARN=$(aws_ iam create-role --role-name "$ROLE" \
    --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
    --description "Resguardo API: logs and Rekognition face detection" --query Role.Arn --output text)
  NEW_ROLE=1
fi
aws_ iam attach-role-policy --role-name "$ROLE" --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
aws_ iam put-role-policy --role-name "$ROLE" --policy-name rekognition-faces --policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["rekognition:DetectFaces","rekognition:CompareFaces"],"Resource":"*"}]}'

# ---------- Daily limit table ----------
if ! aws_ dynamodb describe-table --table-name "$STATS_TABLE" >/dev/null 2>&1; then
  echo "→ Creating DynamoDB table $STATS_TABLE"
  aws_ dynamodb create-table --table-name "$STATS_TABLE" --billing-mode PAY_PER_REQUEST \
    --attribute-definitions AttributeName=pk,AttributeType=S --key-schema AttributeName=pk,KeyType=HASH >/dev/null
  aws_ dynamodb wait table-exists --table-name "$STATS_TABLE"
fi
# Daily counters delete themselves (attribute "ttl")
aws_ dynamodb update-time-to-live --table-name "$STATS_TABLE" --time-to-live-specification Enabled=true,AttributeName=ttl >/dev/null 2>&1 || true
TABLE_ARN=$(aws_ dynamodb describe-table --table-name "$STATS_TABLE" --query Table.TableArn --output text)
aws_ iam put-role-policy --role-name "$ROLE" --policy-name stats-counter --policy-document \
  "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":[\"dynamodb:UpdateItem\"],\"Resource\":\"$TABLE_ARN\"}]}"

# ---------- Package (Linux x86_64 wheels, Python 3.12; Lambda runs Amazon Linux 2023, glibc 2.34) ----------
echo "→ Building package"
rm -rf "$BUILD" && mkdir -p "$BUILD/pkg"
python3 -m pip install -q --target "$BUILD/pkg" --platform manylinux2014_x86_64 --platform manylinux_2_28_x86_64 --implementation cp \
  --python-version 3.12 --only-binary=:all: -r "$HERE/requirements-lambda.txt"
cp -r "$HERE/app" "$BUILD/pkg/"
find "$BUILD/pkg" -name '__pycache__' -type d -prune -exec rm -rf {} +
(cd "$BUILD/pkg" && python3 -c "import shutil; shutil.make_archive('../lambda', 'zip', '.')")
echo "  $(du -h "$ZIP" | cut -f1) zip"

# CF_SECRET travels with the CloudFront front. Durable copy: SSM parameter
# /resguardo/cf-origin-secret (deploy-cloudfront-waf.sh keeps it current).
# Order: env, SSM, local cache, then whatever the function already carries, so a
# teammate without the secret never strips the lock from the running Lambda.
SSM_NAME="/resguardo/cf-origin-secret"
CF_SECRET_VALUE="${CF_SECRET:-}"
if [ -z "$CF_SECRET_VALUE" ]; then
  CF_SECRET_VALUE=$(aws --region "$REGION" ssm get-parameter --name "$SSM_NAME" --with-decryption --query Parameter.Value --output text 2>/dev/null || true)
  [ "$CF_SECRET_VALUE" == "None" ] && CF_SECRET_VALUE=""
fi
if [ -z "$CF_SECRET_VALUE" ] && [ -s "$HERE/.build/cf-secret" ]; then CF_SECRET_VALUE=$(cat "$HERE/.build/cf-secret"); fi
if [ -z "$CF_SECRET_VALUE" ]; then
  CF_SECRET_VALUE=$(aws --region "$REGION" lambda get-function-configuration --function-name "$FUNCTION" --query Environment.Variables.CF_SECRET --output text 2>/dev/null || true)
  [ "$CF_SECRET_VALUE" == "None" ] && CF_SECRET_VALUE=""
fi
ENV_JSON=$(python3 - "$ALLOWED_ORIGINS" "$ALLOWED_ORIGIN_REGEX" "$STATS_TABLE" "$DAILY_LIMIT" "$CF_SECRET_VALUE" <<'PY'
import json
import sys

origins, regex, table, limit, secret = sys.argv[1:6]
variables = {
    "ALLOWED_ORIGINS": origins,
    "ALLOWED_ORIGIN_REGEX": regex,
    "STATS_TABLE": table,
    "DAILY_LIMIT": limit,
}
if secret:
    variables["CF_SECRET"] = secret
print(json.dumps({"Variables": variables}))
PY
)

# ---------- Function ----------
if aws_ lambda get-function --function-name "$FUNCTION" >/dev/null 2>&1; then
  echo "→ Updating function $FUNCTION"
  aws_ lambda update-function-code --function-name "$FUNCTION" --zip-file "fileb://$ZIP" --output text --query FunctionArn >/dev/null
  aws_ lambda wait function-updated-v2 --function-name "$FUNCTION"
  aws_ lambda update-function-configuration --function-name "$FUNCTION" --environment "$ENV_JSON" \
    --memory-size 1024 --timeout 30 --output text --query FunctionArn >/dev/null
else
  echo "→ Creating function $FUNCTION"
  [ -n "${NEW_ROLE:-}" ] && sleep 10   # a new IAM role takes a few seconds to be usable by Lambda
  for attempt in 1 2 3 4 5; do
    if aws_ lambda create-function --function-name "$FUNCTION" --runtime python3.12 --architectures x86_64 \
      --handler app.lambda_handler.handler --role "$ROLE_ARN" --zip-file "fileb://$ZIP" \
      --memory-size 1024 --timeout 30 --environment "$ENV_JSON" --output text --query FunctionArn >/dev/null 2>"$BUILD/err"; then
      break
    fi
    grep -q 'cannot be assumed' "$BUILD/err" && { echo "  role not ready yet, retrying ($attempt)"; sleep 6; continue; }
    cat "$BUILD/err" >&2; exit 1
  done
fi
aws_ lambda wait function-updated-v2 --function-name "$FUNCTION"

if [ -n "$MAX_CONCURRENCY" ]; then
  aws_ lambda put-function-concurrency --function-name "$FUNCTION" --reserved-concurrent-executions "$MAX_CONCURRENCY" >/dev/null
fi

# ---------- Public Function URL ----------
if ! URL=$(aws_ lambda get-function-url-config --function-name "$FUNCTION" --query FunctionUrl --output text 2>/dev/null); then
  echo "→ Creating Function URL"
  URL=$(aws_ lambda create-function-url-config --function-name "$FUNCTION" --auth-type NONE --query FunctionUrl --output text)
  aws_ lambda add-permission --function-name "$FUNCTION" --statement-id public-url \
    --action lambda:InvokeFunctionUrl --principal '*' --function-url-auth-type NONE >/dev/null
  # Newer accounts also require lambda:InvokeFunction for calls made through the URL.
  aws_ lambda add-permission --function-name "$FUNCTION" --statement-id public-url-invoke \
    --action lambda:InvokeFunction --principal '*' --invoked-via-function-url >/dev/null 2>&1 || true
fi

# ---------- Logs: keep only 14 days (they hold error codes, never images) ----------
aws_ logs create-log-group --log-group-name "/aws/lambda/$FUNCTION" 2>/dev/null || true
aws_ logs put-retention-policy --log-group-name "/aws/lambda/$FUNCTION" --retention-in-days 14

rm -rf "$BUILD/pkg"
echo "✓ Backend URL: ${URL%/}"
echo "  Health check: curl ${URL%/}/health"
