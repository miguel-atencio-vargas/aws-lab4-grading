# AWS Serverless File Storage API

Link to the Google Doc:
https://docs.google.com/document/d/1iOJS6q5jeNuXfupmmDQk3N1rhz-8TZU3dM4kNzBoD-c/edit?usp=sharing

A production-ready serverless file storage solution using AWS CloudFormation (Infrastructure as Code), HTTP API Gateway, Lambda functions, and S3. This system provides secure file upload and download capabilities using pre-signed URLs.

## 🏗️ Architecture Overview

```mermaid
graph TD
    Client[Client]
    subgraph AWS_Cloud [AWS Cloud]
        API[HTTP API Gateway]
        UploadLambda[Upload URL Generator<br/>Node.js 20.x]
        DownloadLambda[Download Redirect<br/>Node.js 20.x]
        IAM[IAM Role<br/>Least Privilege]
        S3[S3 Bucket<br/>Private]
        CW[CloudWatch Logs]
    end

    %% Upload Flow
    Client -- 1. POST /upload --> API
    API -- 2. Invoke --> UploadLambda
    UploadLambda -.-> IAM
    UploadLambda -- 3. Gen Pre-signed URL --> S3
    UploadLambda -- 4. Return URL --> API
    API -- 5. Return Response --> Client
    Client -- 6. PUT File (Direct) --> S3

    %% Download Flow
    Client -- 7. GET /download/{key} --> API
    API -- 8. Invoke --> DownloadLambda
    DownloadLambda -.-> IAM
    DownloadLambda -- 9. Check & Gen URL --> S3
    DownloadLambda -- 11. Return 307 --> API
    API -- 12. 307 Redirect --> Client
    Client -- 13. GET File (Follow Redirect) --> S3

    %% Logging
    UploadLambda -.-> CW
    DownloadLambda -.-> CW
    API -.-> CW

    classDef aws fill:#FF9900,stroke:#232F3E,stroke-width:2px,color:white;
    classDef client fill:#3b82f6,stroke:#2563eb,stroke-width:2px,color:white;
    
    class API,UploadLambda,DownloadLambda,IAM,S3,CW aws;
    class Client client;
```

### Components

- **HTTP API Gateway**: Serverless HTTP API with two endpoints
- **Lambda Functions**: Node.js 20.x with AWS SDK v3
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
  
  # Lambda Functions - Node.js 20.x with AWS SDK v3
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

2. **Set up AWS IAM Role for GitHub Actions (OIDC - Best Practice):**

   Instead of using long-lived access keys, we'll use **IAM Roles with OIDC** for temporary, secure credentials.

   ### Step 2.1: Create OIDC Provider (One-time setup per AWS account)

   **Via AWS Console:**
   
   1. Go to [IAM Console](https://console.aws.amazon.com/iam/)
   2. Click **"Identity providers"** in left sidebar
   3. Click **"Add provider"**
   4. Select provider type: **"OpenID Connect"**
   5. Configure:
      - **Provider URL**: `https://token.actions.githubusercontent.com`
      - Click **"Get thumbprint"** (auto-fills)
      - **Audience**: `sts.amazonaws.com`
   6. Click **"Add provider"**

   **Via AWS CLI:**
   ```bash
   aws iam create-open-id-connect-provider \
     --url "https://token.actions.githubusercontent.com" \
     --client-id-list "sts.amazonaws.com" \
     --thumbprint-list "6938fd4d98bab03faadb97b34396831e3780aea1"
   ```

   ### Step 2.2: Create IAM Role for GitHub Actions

   **Via AWS Console:**

   1. Go to [IAM Roles](https://console.aws.amazon.com/iam/home#/roles)
   2. Click **"Create role"**
   3. Select **"Web identity"**
   4. Configure:
      - **Identity provider**: `token.actions.githubusercontent.com`
      - **Audience**: `sts.amazonaws.com`
   5. Click **"Next"**
   6. Attach permissions policies:
      - `AWSCloudFormationFullAccess`
      - `IAMFullAccess`
      - `AWSLambda_FullAccess`
      - `AmazonS3FullAccess`
      - `AmazonAPIGatewayAdministrator`
      - `CloudWatchLogsFullAccess`
      - `IAMFullAccess`
   7. Click **"Next"**
   8. **Role name**: `GitHubActionsDeployRole`
   9. Click **"Create role"**
   10. **Edit Trust Policy**:
       - Click on the newly created role
       - Go to **"Trust relationships"** tab
       - Click **"Edit trust policy"**
       - Replace with this (update `YOUR_GITHUB_USERNAME` and `YOUR_REPO_NAME`):

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Principal": {
           "Federated": "arn:aws:iam::YOUR_AWS_ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com"
         },
         "Action": "sts:AssumeRoleWithWebIdentity",
         "Condition": {
           "StringEquals": {
             "token.actions.githubusercontent.com:aud": "sts.amazonaws.com"
           },
           "StringLike": {
             "token.actions.githubusercontent.com:sub": "repo:YOUR_GITHUB_USERNAME/YOUR_REPO_NAME:*"
           }
         }
       }
     ]
   }
   ```

   11. Click **"Update policy"**
   12. Copy the **Role ARN** (looks like: `arn:aws:iam::123456789012:role/GitHubActionsDeployRole`)

   **Via AWS CLI:**

   ```bash
   # Get your AWS Account ID
   AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
   
   # Create trust policy file (replace YOUR_GITHUB_USERNAME/YOUR_REPO_NAME)
   cat > trust-policy.json <<EOF
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Principal": {
           "Federated": "arn:aws:iam::${AWS_ACCOUNT_ID}:oidc-provider/token.actions.githubusercontent.com"
         },
         "Action": "sts:AssumeRoleWithWebIdentity",
         "Condition": {
           "StringEquals": {
             "token.actions.githubusercontent.com:aud": "sts.amazonaws.com"
           },
           "StringLike": {
             "token.actions.githubusercontent.com:sub": "repo:YOUR_GITHUB_USERNAME/YOUR_REPO_NAME:*"
           }
         }
       }
     ]
   }
   EOF

   # Create the role
   aws iam create-role \
     --role-name GitHubActionsDeployRole \
     --assume-role-policy-document file://trust-policy.json

   # Attach policies
   aws iam attach-role-policy --role-name GitHubActionsDeployRole \
     --policy-arn arn:aws:iam::aws:policy/AWSCloudFormationFullAccess
   
   aws iam attach-role-policy --role-name GitHubActionsDeployRole \
     --policy-arn arn:aws:iam::aws:policy/IAMFullAccess
   
   aws iam attach-role-policy --role-name GitHubActionsDeployRole \
     --policy-arn arn:aws:iam::aws:policy/AWSLambda_FullAccess
   
   aws iam attach-role-policy --role-name GitHubActionsDeployRole \
     --policy-arn arn:aws:iam::aws:policy/AmazonS3FullAccess
   
   aws iam attach-role-policy --role-name GitHubActionsDeployRole \
     --policy-arn arn:aws:iam::aws:policy/AmazonAPIGatewayAdministrator
   
   aws iam attach-role-policy --role-name GitHubActionsDeployRole \
     --policy-arn arn:aws:iam::aws:policy/CloudWatchLogsFullAccess

   # Get the Role ARN
   aws iam get-role --role-name GitHubActionsDeployRole --query 'Role.Arn' --output text
   ```

   ### Step 2.3: Configure GitHub Repository Settings

   1. Go to your forked GitHub repository
   2. Go to **Settings** → **Secrets and variables** → **Actions**
   3. Click **"New repository secret"** and add:

      | Secret Name | Value | Example |
      |------------|-------|---------|
      | `AWS_ROLE_ARN` | IAM Role ARN from previous step | `arn:aws:iam::123456789012:role/GitHubActionsDeployRole` |
      | `AWS_REGION` | AWS region to deploy to | `us-east-1` |

   4. **Verify secrets are set** - you should see 2 secrets listed

   > **Security Benefits**: 
   > - ✅ No long-lived credentials stored
   > - ✅ Temporary credentials auto-expire
   > - ✅ Role can only be assumed by your specific GitHub repo
   > - ✅ Follows AWS security best practices

3. **Trigger deployment:**
   - **Option A - Automatic**: Push code to `main` branch:
     ```bash
     git add .
     git commit -m "Deploy file storage API"
     git push origin main
     ```
   - **Option B - Manual**: Go to GitHub repository → `Actions` tab → `Deploy File Storage API` → Click `Run workflow` → Select branch `main` → Click `Run workflow`

4. **View deployment results:**
   - Go to the `Actions` tab in your GitHub repository
   - Click on the latest workflow run
   - Monitor deployment progress in real-time
   - Once complete, scroll to bottom to see job summary with:
     - ✅ API Endpoint URL
     - ✅ S3 Bucket name
     - ✅ Test commands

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
- [AWS SDK for JavaScript v3](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/)
- [HTTP API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api.html)
- [S3 Pre-Signed URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html)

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
- AWS SDK team for the modular v3 SDK
