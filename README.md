# AWS Serverless File Storage API

A production-ready serverless file storage solution using AWS CloudFormation (Infrastructure as Code), HTTP API Gateway, Lambda functions, and S3. This system provides secure file upload and download capabilities using pre-signed URLs.

## 🏗️ Architecture Overview

![Architecture Diagram](https://www.plantuml.com/plantuml/proxy?src=https://raw.githubusercontent.com/YOUR_USERNAME/YOUR_REPO/main/diagrams/architecture.puml)

> **Note:** Replace `YOUR_USERNAME/YOUR_REPO` in the URL above with your actual GitHub repository path, or view the diagram directly at [PlantText](https://www.planttext.com/) by pasting the contents of [`diagrams/architecture.puml`](diagrams/architecture.puml).

### Components

- **HTTP API Gateway**: Serverless HTTP API with two endpoints
- **Lambda Functions**: Node.js 20.x with Express framework
  - Upload URL Generator: Creates pre-signed PUT URLs
  - Download Redirect: Creates pre-signed GET URLs with HTTP 307 redirects
- **S3 Bucket**: Private storage with encryption and versioning
- **IAM Role**: Least-privilege access for Lambda functions
- **CloudWatch Logs**: Centralized logging for debugging

### Data Flow

**Upload Flow:**
1. Client requests upload URL via `POST /upload`
2. Lambda generates unique object key and pre-signed URL (15 min expiry)
3. Client uploads file directly to S3 using pre-signed URL

**Download Flow:**
1. Client requests file via `GET /download/{key}`
2. Lambda verifies object exists and generates pre-signed URL (1 hour expiry)
3. Lambda returns HTTP 307 redirect
4. Client follows redirect to download from S3

## 🔌 API Endpoints

### Endpoint A: POST /upload

Generate a short-lived pre-signed URL for uploading files to S3.

**Request:**
```bash
POST https://{api-id}.execute-api.{region}.amazonaws.com/upload
Content-Type: application/json

{
  "filename": "example.txt",           # Optional: original filename
  "content_type": "text/plain",        # Optional: MIME type (default: application/octet-stream)
  "metadata": {                        # Optional: custom metadata
    "author": "John Doe",
    "department": "Engineering"
  }
}
```

**Response (200 OK):**
```json
{
  "object_key": "uploads/abc123-1234567890-example.txt",
  "upload_url": "https://bucket-name.s3.amazonaws.com/uploads/...?X-Amz-Algorithm=...",
  "expires_in": 900,
  "content_type": "text/plain"
}
```

**Error Responses:**
- `400 Bad Request`: Invalid input parameters
- `500 Internal Server Error`: Failed to generate URL

### Endpoint B: GET /download/{key}

Generate a pre-signed download URL and redirect the client to it.

**Request:**
```bash
GET https://{api-id}.execute-api.{region}.amazonaws.com/download/{object-key}
```

**Response (307 Temporary Redirect):**
```
HTTP/1.1 307 Temporary Redirect
Location: https://bucket-name.s3.amazonaws.com/uploads/...?X-Amz-Algorithm=...
Cache-Control: no-cache, no-store, must-revalidate
```

**Error Responses:**
- `400 Bad Request`: Missing object key
- `404 Not Found`: Object does not exist
- `500 Internal Server Error`: Failed to generate URL

## 🔀 HTTP Redirect Status Code: 307 (Temporary Redirect)

### Why 307?

I chose **HTTP 307 (Temporary Redirect)** for the download endpoint based on the following criteria:

| Status Code | Method Preservation | Permanent | Use Case |
|-------------|-------------------|-----------|----------|
| **307** ✅ | **Yes** | No | Temporary redirect, method preserved |
| 302 | No (changes to GET) | No | Legacy temporary redirect |
| 301 | No (changes to GET) | Yes | Permanent redirect |
| 308 | Yes | Yes | Permanent redirect, method preserved |

### Justification:

1. **Method Preservation**: 307 guarantees the client will use GET when following the redirect, preventing any accidental method changes
2. **Temporary Nature**: Pre-signed URLs expire after 1 hour, making this explicitly temporary
3. **Semantic Correctness**: Best represents the intent - a temporary redirect that preserves the request method
4. **Client Compatibility**: Modern HTTP clients handle 307 correctly, and it's more explicit than 302

### Alternative Considered:

**302 (Found)** was considered but rejected because:
- Less explicit about method preservation
- Historical browser behavior varies (some change method to GET, some don't)
- 307 provides clearer semantics for modern applications

## 🛠️ Infrastructure as Code

### CloudFormation Template

The complete infrastructure is defined in [`cloudformation/infrastructure.yaml`](cloudformation/infrastructure.yaml).

**Key Resources:**

```yaml
Resources:
  # S3 Bucket - Private storage with encryption
  FileStorageBucket:
    Type: AWS::S3::Bucket
    Properties:
      BucketEncryption: AES256
      VersioningConfiguration: Enabled
      PublicAccessBlockConfiguration: Block All
  
  # IAM Role - Least privilege access
  LambdaExecutionRole:
    Type: AWS::IAM::Role
    Properties:
      Policies:
        - PolicyName: S3AccessPolicy
          PolicyDocument:
            Statement:
              - Effect: Allow
                Action: [s3:PutObject, s3:GetObject, s3:HeadObject]
                Resource: !Sub '${FileStorageBucket.Arn}/*'
  
  # Lambda Functions - Node.js 20.x with Express
  UploadUrlFunction:
    Type: AWS::Lambda::Function
    Properties:
      Runtime: nodejs20.x
      Handler: index.handler
      MemorySize: 256MB
      Timeout: 30s
  
  # HTTP API Gateway
  HttpApi:
    Type: AWS::ApiGatewayV2::Api
    Properties:
      ProtocolType: HTTP
      CorsConfiguration: Enabled
```

### IAM Permissions Required

#### For Deployment (User/Role deploying the stack):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "cloudformation:*",
        "s3:*",
        "lambda:*",
        "apigateway:*",
        "iam:CreateRole",
        "iam:PutRolePolicy",
        "iam:AttachRolePolicy",
        "iam:PassRole",
        "logs:CreateLogGroup",
        "logs:CreateLogStream",
        "logs:PutLogEvents"
      ],
      "Resource": "*"
    }
  ]
}
```

#### For Runtime (Lambda Execution Role - defined in CloudFormation):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:PutObject",
        "s3:GetObject",
        "s3:HeadObject"
      ],
      "Resource": "arn:aws:s3:::bucket-name/*"
    },
    {
      "Effect": "Allow",
      "Action": [
        "s3:ListBucket"
      ],
      "Resource": "arn:aws:s3:::bucket-name"
    },
    {
      "Effect": "Allow",
      "Action": [
        "logs:CreateLogGroup",
        "logs:CreateLogStream",
        "logs:PutLogEvents"
      ],
      "Resource": "arn:aws:logs:*:*:*"
    }
  ]
}
```

**Note:** The Lambda execution role is automatically created by CloudFormation with least-privilege permissions.

## 🚀 Deployment Instructions

### Prerequisites

- AWS account with appropriate IAM permissions
- GitHub account
- Git (for version control)

### Automated Deployment via GitHub Actions

1. **Fork this repository** to your GitHub account

2. **Configure GitHub Secrets:**

   Go to: `Settings` → `Secrets and variables` → `Actions` → `New repository secret`

   Add the following secrets:
   - `AWS_ACCESS_KEY_ID`: Your AWS access key
   - `AWS_SECRET_ACCESS_KEY`: Your AWS secret key
   - `AWS_REGION`: AWS region (e.g., `us-east-1`)
   - `AWS_ACCOUNT_ID`: Your AWS account ID (12-digit number)

3. **Trigger deployment:**
   - **Automatic**: Push to `main` branch
   - **Manual**: Go to `Actions` tab → `Deploy File Storage API` → `Run workflow`

4. **View deployment results:**
   - Check the Actions tab for deployment status
   - API endpoint and bucket name will be displayed in job summary

## 📋 Usage Examples

### Complete Upload & Download Flow

```bash
# Set your API endpoint
export API_ENDPOINT="https://abc123.execute-api.us-east-1.amazonaws.com"

# Step 1: Get upload URL
echo "Step 1: Requesting upload URL..."
RESPONSE=$(curl -s -X POST ${API_ENDPOINT}/upload \
  -H "Content-Type: application/json" \
  -d '{
    "filename": "test.txt",
    "content_type": "text/plain",
    "metadata": {
      "author": "DevOps Team",
      "project": "File Storage API"
    }
  }')

echo "Response: $RESPONSE"

# Extract upload URL and object key
UPLOAD_URL=$(echo $RESPONSE | jq -r '.upload_url')
OBJECT_KEY=$(echo $RESPONSE | jq -r '.object_key')

echo "Upload URL: $UPLOAD_URL"
echo "Object Key: $OBJECT_KEY"

# Step 2: Upload file to S3 using pre-signed URL
echo -e "\nStep 2: Uploading file..."
echo "Hello from AWS Serverless File Storage!" > test.txt

curl -X PUT "$UPLOAD_URL" \
  -H "Content-Type: text/plain" \
  --data-binary @test.txt \
  -w "\nHTTP Status: %{http_code}\n"

# Step 3: Download file via redirect
echo -e "\nStep 3: Downloading file..."
curl -L -v ${API_ENDPOINT}/download/${OBJECT_KEY} \
  -o downloaded-test.txt \
  2>&1 | grep -E "(< HTTP|< Location)"

# Verify downloaded content
echo -e "\nDownloaded content:"
cat downloaded-test.txt

# Cleanup
rm test.txt downloaded-test.txt
```

### Individual Examples

**1. Get Upload URL:**
```bash
curl -X POST https://abc123.execute-api.us-east-1.amazonaws.com/upload \
  -H "Content-Type: application/json" \
  -d '{
    "filename": "document.pdf",
    "content_type": "application/pdf"
  }'
```

**2. Upload File Using Pre-Signed URL:**
```bash
# Use the upload_url from previous response
curl -X PUT "https://bucket-name.s3.amazonaws.com/uploads/...?X-Amz-Algorithm=..." \
  -H "Content-Type: application/pdf" \
  --data-binary @document.pdf
```

**3. Download File (with redirect):**
```bash
# -L flag tells curl to follow redirects
# -v flag shows verbose output including redirect
curl -L https://abc123.execute-api.us-east-1.amazonaws.com/download/uploads/abc123-1234567890-document.pdf \
  -o downloaded-document.pdf
```

**4. View Redirect Without Following (debug):**
```bash
# See the 307 redirect response
curl -v https://abc123.execute-api.us-east-1.amazonaws.com/download/uploads/abc123-1234567890-document.pdf \
  2>&1 | grep -E "(< HTTP|< Location)"
```

## 🔍 Testing & Validation

### After Deployment

Once deployed via GitHub Actions, the API endpoint will be available in the workflow job summary.

### Check Logs

```bash
# Upload function logs
aws logs tail /aws/lambda/file-storage-api-upload-url-generator --follow

# Download function logs
aws logs tail /aws/lambda/file-storage-api-download-redirect --follow

# API Gateway logs
aws logs tail /aws/apigateway/file-storage-api-http-api --follow
```

### Validate CloudFormation Template (Optional)

```bash
aws cloudformation validate-template \
  --template-body file://cloudformation/infrastructure.yaml
```

## 🔐 Security Best Practices

- ✅ **Private S3 Bucket**: No public access enabled
- ✅ **Server-Side Encryption**: AES256 encryption at rest
- ✅ **Least Privilege IAM**: Lambda role has minimal required permissions
- ✅ **CORS Configured**: Controlled cross-origin access
- ✅ **Pre-Signed URLs**: Time-limited access (15 min upload, 1 hour download)
- ✅ **HTTPS Only**: All API and S3 access over TLS
- ✅ **Versioning Enabled**: S3 versioning for data protection
- ✅ **CloudWatch Logging**: All actions logged for audit

## 🧹 Cleanup

To delete all resources and avoid AWS charges:

```bash
# Delete CloudFormation stack (this will handle most resources)
aws cloudformation delete-stack --stack-name file-storage-api

# Wait for stack deletion
aws cloudformation wait stack-delete-complete --stack-name file-storage-api

# Manually empty and delete S3 bucket if needed
BUCKET_NAME=$(aws cloudformation describe-stacks \
  --stack-name file-storage-api \
  --query "Stacks[0].Outputs[?OutputKey=='BucketName'].OutputValue" \
  --output text 2>/dev/null || echo "")

if [ ! -z "$BUCKET_NAME" ]; then
  aws s3 rm s3://${BUCKET_NAME} --recursive
  aws s3 rb s3://${BUCKET_NAME}
fi
```

## 📚 Additional Resources

- [AWS CloudFormation Documentation](https://docs.aws.amazon.com/cloudformation/)
- [AWS Lambda with Node.js](https://docs.aws.amazon.com/lambda/latest/dg/lambda-nodejs.html)
- [HTTP API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api.html)
- [S3 Pre-Signed URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html)
- [Express.js Documentation](https://expressjs.com/)
- [serverless-http](https://github.com/dougmoscrop/serverless-http)

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

This project is licensed under the ISC License.

## 👥 Authors

- **DevOps Team** - *Initial work*

## 🙏 Acknowledgments

- AWS for providing excellent serverless infrastructure
- Express.js community for the web framework
- serverless-http for making Express compatible with Lambda
