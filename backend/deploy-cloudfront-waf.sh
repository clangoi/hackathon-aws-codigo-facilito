#!/usr/bin/env bash
# CloudFront + AWS WAF in front of the Lambda Function URL, plus a shared origin secret.
# Safe to run again: it reuses the web ACL, the distribution and the stored secret.
#
#   AWS_PROFILE=rekognition-dev ./deploy-cloudfront-waf.sh
#
# Layers it sets up:
#   1. Web ACL "resguardo-waf" (CloudFront scope): blocks any IP over RATE_LIMIT
#      requests per 5 minutes. Everything else is allowed.
#   2. CloudFront distribution: HTTPS-only origin (the Function URL), no caching,
#      PriceClass 100, web ACL attached via UpdateDistribution.
#   3. Shared secret "x-resguardo-origin": the distribution sends it to the origin and
#      the same value is set as CF_SECRET on the Lambda. The API refuses (403) any
#      request without it, so the public Function URL only works through CloudFront.
#
# Small monthly cost: web ACL ($5) + one rule ($1) + CloudFront traffic.
# CloudFront only accepts fixed method bundles, so the distribution allows the full
# seven-method set; the API itself answers non-GET/POST with 404/405.
set -euo pipefail

FUNCTION="${FUNCTION:-resguardo-api}"
ACL_NAME="${ACL_NAME:-resguardo-waf}"
RATE_LIMIT="${RATE_LIMIT:-2000}"                 # requests per 5 minutes per IP
CF_COMMENT="resguardo-api-front"
REGION="${AWS_REGION:-us-east-2}"

PROFILE_ARGS=()
[ -n "${AWS_PROFILE:-}" ] && PROFILE_ARGS=(--profile "$AWS_PROFILE")
awsr() { aws "${PROFILE_ARGS[@]}" --region "$REGION" "$@"; }     # Lambda
awsg() { aws "${PROFILE_ARGS[@]}" --region us-east-1 "$@"; }     # CloudFront, WAF

HERE="$(cd "$(dirname "$0")" && pwd)"
BUILD="$HERE/.build"
mkdir -p "$BUILD"
SECRET_FILE="$BUILD/cf-secret"

# ---------- Shared origin secret: durable copy in SSM, local file only as cache ----------
SSM_NAME="/resguardo/cf-origin-secret"
get_ssm() { aws "${PROFILE_ARGS[@]}" --region "$REGION" ssm get-parameter --name "$SSM_NAME" --with-decryption --query Parameter.Value --output text 2>/dev/null || true; }
put_ssm() { aws "${PROFILE_ARGS[@]}" --region "$REGION" ssm put-parameter --name "$SSM_NAME" --type SecureString --value "$1" --overwrite >/dev/null; }

SECRET=""
if [ -n "${CF_SECRET:-}" ]; then
  SECRET="$CF_SECRET"
fi
if [ -z "$SECRET" ]; then SECRET=$(get_ssm); [ "$SECRET" == "None" ] && SECRET=""; fi
if [ -z "$SECRET" ] && [ -s "$SECRET_FILE" ]; then SECRET=$(cat "$SECRET_FILE"); fi
if [ -z "$SECRET" ]; then
  SECRET=$(python3 -c 'import secrets; print(secrets.token_hex(24))')
fi
printf '%s' "$SECRET" > "$SECRET_FILE"
chmod 600 "$SECRET_FILE"
if [ "$(get_ssm)" != "$SECRET" ]; then
  if put_ssm "$SECRET"; then
    echo "→ Secret saved in SSM parameter $SSM_NAME"
  else
    echo "⚠ Could not write SSM $SSM_NAME (permissions?): the local file remains the only durable copy" >&2
  fi
fi

echo "→ Account: $(awsr sts get-caller-identity --query Account --output text)"

FN_URL=$(awsr lambda get-function-url-config --function-name "$FUNCTION" --query FunctionUrl --output text)
ORIGIN_HOST=$(printf '%s\n' "$FN_URL" | sed -e 's#^https://##' -e 's#/$##')
echo "→ Origin (Function URL): $ORIGIN_HOST"

# ---------- Lambda: set CF_SECRET, keeping the rest of its environment ----------
# Rotation without downtime: while CloudFront still sends the old secret, the Lambda
# accepts both ("new,old"); once the distribution is deployed, only the new one.
set_lambda_secret() {
  awsr lambda get-function-configuration --function-name "$FUNCTION" \
    --query Environment.Variables --output json > "$BUILD/lambda-env.json" 2>/dev/null || echo '{}' > "$BUILD/lambda-env.json"
  python3 - "$BUILD/lambda-env.json" "$1" "$BUILD/lambda-env-out.json" <<'PY2'
import json
import sys

with open(sys.argv[1]) as f:
    variables = json.load(f) or {}
variables["CF_SECRET"] = sys.argv[2]
with open(sys.argv[3], "w") as f:
    json.dump({"Variables": variables}, f)
PY2
  awsr lambda update-function-configuration --function-name "$FUNCTION" \
    --environment "file://$BUILD/lambda-env-out.json" >/dev/null
  awsr lambda wait function-updated-v2 --function-name "$FUNCTION"
}
OLD_SECRET=$(awsr lambda get-function-configuration --function-name "$FUNCTION" --query Environment.Variables.CF_SECRET --output text 2>/dev/null || true)
[ "$OLD_SECRET" == "None" ] && OLD_SECRET=""
OLD_SECRET="${OLD_SECRET%%,*}"   # an interrupted rotation leaves "new,old": keep the first
if [ -n "$OLD_SECRET" ] && [ "$OLD_SECRET" != "$SECRET" ]; then
  set_lambda_secret "$SECRET,$OLD_SECRET"
  echo "→ CF_SECRET rotating on $FUNCTION: new and old accepted until CloudFront deploys"
else
  set_lambda_secret "$SECRET"
  echo "→ CF_SECRET set on $FUNCTION"
fi

# ---------- Web ACL (CloudFront scope lives in us-east-1) ----------
ACL_ARN=$(awsg wafv2 list-web-acls --scope CLOUDFRONT --query "WebACLs[?Name=='$ACL_NAME'].ARN | [0]" --output text)
if [ -z "$ACL_ARN" ] || [ "$ACL_ARN" == "None" ]; then
  echo "→ Creating web ACL $ACL_NAME (block over $RATE_LIMIT req / 5 min / IP)"
  cat > "$BUILD/wacl.json" <<EOF
{
  "Name": "$ACL_NAME",
  "Scope": "CLOUDFRONT",
  "DefaultAction": {"Allow": {}},
  "Rules": [{
    "Name": "rate-per-ip",
    "Priority": 1,
    "Statement": {"RateBasedStatement": {"Limit": $RATE_LIMIT, "AggregateKeyType": "IP"}},
    "Action": {"Block": {}},
    "VisibilityConfig": {"SampledRequestsEnabled": true, "CloudWatchMetricsEnabled": true, "MetricName": "resguardoRatePerIp"}
  }],
  "VisibilityConfig": {"SampledRequestsEnabled": true, "CloudWatchMetricsEnabled": true, "MetricName": "resguardoWaf"}
}
EOF
  ACL_ARN=$(awsg wafv2 create-web-acl --scope CLOUDFRONT --cli-input-json "file://$BUILD/wacl.json" --query Summary.ARN --output text)
fi
echo "→ Web ACL: $ACL_ARN"

# ---------- CloudFront distribution ----------
DIST_ID=$(awsg cloudfront list-distributions --query "DistributionList.Items[?Comment=='$CF_COMMENT'].Id | [0]" --output text)
if [ -z "$DIST_ID" ] || [ "$DIST_ID" == "None" ]; then
  echo "→ Creating distribution (origin $ORIGIN_HOST)"
  CACHE_POLICY=$(awsg cloudfront list-cache-policies --query "CachePolicyList.Items[?CachePolicy.CachePolicyConfig.Name=='Managed-CachingDisabled'].CachePolicy.Id | [0]" --output text)
  ORP_POLICY=$(awsg cloudfront list-origin-request-policies --query "OriginRequestPolicyList.Items[?OriginRequestPolicy.OriginRequestPolicyConfig.Name=='Managed-AllViewerExceptHostHeader'].OriginRequestPolicy.Id | [0]" --output text)
  if [ -z "$CACHE_POLICY" ] || [ "$CACHE_POLICY" == "None" ] || [ -z "$ORP_POLICY" ] || [ "$ORP_POLICY" == "None" ]; then
    echo "✗ Could not resolve the managed CloudFront policies (CachingDisabled / AllViewerExceptHostHeader)" >&2
    exit 1
  fi
  cat > "$BUILD/dist.json" <<EOF
{
  "CallerReference": "resguardo-cf-v1",
  "Comment": "$CF_COMMENT",
  "Enabled": true,
  "HttpVersion": "http2",
  "PriceClass": "PriceClass_100",
  "Origins": {"Quantity": 1, "Items": [{
    "Id": "resguardo-api", "DomainName": "$ORIGIN_HOST",
    "CustomHeaders": {"Quantity": 1, "Items": [
      {"HeaderName": "x-resguardo-origin", "HeaderValue": "$SECRET"}
    ]},
    "CustomOriginConfig": {"HTTPPort": 80, "HTTPSPort": 443, "OriginProtocolPolicy": "https-only",
      "OriginSslProtocols": {"Quantity": 1, "Items": ["TLSv1.2"]}}
  }]},
  "DefaultCacheBehavior": {
    "TargetOriginId": "resguardo-api",
    "ViewerProtocolPolicy": "redirect-to-https",
    "AllowedMethods": {"Quantity": 7, "Items": ["HEAD", "DELETE", "POST", "GET", "OPTIONS", "PUT", "PATCH"],
      "CachedMethods": {"Quantity": 2, "Items": ["GET", "HEAD"]}},
    "CachePolicyId": "$CACHE_POLICY",
    "OriginRequestPolicyId": "$ORP_POLICY",
    "Compress": false
  }
}
EOF
  DIST_ID=$(awsg cloudfront create-distribution --distribution-config "file://$BUILD/dist.json" --query Distribution.Id --output text)
else
  echo "→ Reusing distribution $DIST_ID"
fi
DOMAIN=$(awsg cloudfront get-distribution --id "$DIST_ID" --query Distribution.DomainName --output text)
CF_URL="https://$DOMAIN"

# ---------- Attach the web ACL and the origin secret (UpdateDistribution) ----------
ETAG=$(awsg cloudfront get-distribution-config --id "$DIST_ID" --query ETag --output text)
awsg cloudfront get-distribution-config --id "$DIST_ID" --query DistributionConfig --output json > "$BUILD/cfg.json"
python3 - "$BUILD/cfg.json" "$ACL_ARN" "$SECRET" <<'PY'
import json
import sys

path, acl, secret = sys.argv[1], sys.argv[2], sys.argv[3]
with open(path) as f:
    cfg = json.load(f)
cfg["WebACLId"] = acl  # WAFv2: CloudFront expects the web ACL ARN here
for origin in cfg.get("Origins", {}).get("Items", []):
    headers = [
        h for h in origin.get("CustomHeaders", {}).get("Items", [])
        if h.get("HeaderName") != "x-resguardo-origin"
    ]
    headers.append({"HeaderName": "x-resguardo-origin", "HeaderValue": secret})
    origin["CustomHeaders"] = {"Quantity": len(headers), "Items": headers}
with open(path, "w") as f:
    json.dump(cfg, f)
PY
awsg cloudfront update-distribution --id "$DIST_ID" --if-match "$ETAG" \
  --distribution-config "file://$BUILD/cfg.json" >/dev/null
echo "→ WAF + origin secret attached to $DOMAIN (distribution updating)"

echo "→ Waiting for the distribution to deploy (a few minutes)…"
awsg cloudfront wait distribution-deployed --id "$DIST_ID"
if [ -n "$OLD_SECRET" ] && [ "$OLD_SECRET" != "$SECRET" ]; then
  set_lambda_secret "$SECRET"
  echo "→ Rotation finished: the old secret no longer opens the API"
fi

# ---------- Verify: CloudFront serves, the direct URL does not ----------
CODE=$(curl -sS -m 30 -o /dev/null -w '%{http_code}' "$CF_URL/health" || true)
DIRECT=$(curl -sS -m 30 -o /dev/null -w '%{http_code}' "${FN_URL%/}/health" || true)
if [ "$CODE" != "200" ]; then
  echo "✗ CloudFront health check returned '$CODE'. The secret is in .build/cf-secret; check the function logs." >&2
  exit 1
fi

echo "✓ Front URL (use this one): $CF_URL"
echo "  Health through CloudFront: $CODE"
echo "  Direct Function URL now returns: $DIRECT (expected: 403)"
echo "  WAF: over $RATE_LIMIT requests / 5 min / IP is blocked"
