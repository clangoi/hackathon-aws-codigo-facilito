"""AWS Lambda entry point: adapts the FastAPI app to Lambda Function URL events."""

from mangum import Mangum

from .main import app

handler = Mangum(app, lifespan="off")
