import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { v4 as uuidv4 } from 'uuid';

const s3Client = new S3Client({});
const BUCKET_NAME = process.env.BUCKET_NAME;
const UPLOAD_EXPIRATION = parseInt(process.env.UPLOAD_EXPIRATION || '900', 10); // 15 minutes

/**
 * Lambda handler for generating pre-signed upload URLs
 * 
 * Event (API Gateway HTTP API format):
 * {
 *   "body": "{\"filename\": \"example.txt\", \"content_type\": \"text/plain\", \"metadata\": {...}}",
 *   "requestContext": {...},
 *   "headers": {...}
 * }
 */
export const handler = async (event) => {
  console.log('Event received:', JSON.stringify(event, null, 2));

  try {
    // Parse request body
    const body = event.body ? JSON.parse(event.body) : {};
    const { filename, content_type = 'application/octet-stream', metadata = {} } = body;

    // Generate unique object key
    const timestamp = Date.now();
    const uniqueId = uuidv4();
    const sanitizedFilename = filename
      ? filename.replace(/[^a-zA-Z0-9._-]/g, '_')
      : 'file';
    const objectKey = `uploads/${uniqueId}-${timestamp}-${sanitizedFilename}`;

    // Prepare S3 command for pre-signed URL
    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: objectKey,
      ContentType: content_type,
      Metadata: metadata,
    });

    // Generate pre-signed URL
    const uploadUrl = await getSignedUrl(s3Client, command, {
      expiresIn: UPLOAD_EXPIRATION,
    });

    // Return successful response
    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
      },
      body: JSON.stringify({
        object_key: objectKey,
        upload_url: uploadUrl,
        expires_in: UPLOAD_EXPIRATION,
        content_type: content_type,
      }),
    };

  } catch (error) {
    console.error('Error generating upload URL:', error);

    return {
      statusCode: 500,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
      body: JSON.stringify({
        error: 'Failed to generate upload URL',
        message: error.message,
      }),
    };
  }
};
