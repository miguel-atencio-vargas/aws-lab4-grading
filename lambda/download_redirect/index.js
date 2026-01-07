import { S3Client, HeadObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const s3Client = new S3Client({});
const BUCKET_NAME = process.env.BUCKET_NAME;
const DOWNLOAD_EXPIRATION = parseInt(process.env.DOWNLOAD_EXPIRATION || '3600', 10); // 1 hour

/**
 * Lambda handler for downloading files via HTTP 307 redirect
 * 
 * Event (API Gateway HTTP API format):
 * {
 *   "pathParameters": { "key": "uploads/..." },
 *   "rawPath": "/download/uploads/...",
 *   "requestContext": {...}
 * }
 * 
 * Returns HTTP 307 Temporary Redirect
 * 
 * Status Code Justification:
 * Using 307 (Temporary Redirect) because:
 * - Explicitly preserves the HTTP method (GET in this case)
 * - Semantically correct for temporary URLs (pre-signed URLs expire)
 * - More explicit than 302 about the temporary nature and method preservation
 */
export const handler = async (event) => {
    console.log('Event received:', JSON.stringify(event, null, 2));

    try {
        // Extract object key from path parameter or rawPath
        let objectKey = event.pathParameters?.key;

        // If key is not in pathParameters, try to extract from rawPath
        if (!objectKey && event.rawPath) {
            const match = event.rawPath.match(/\/download\/(.+)/);
            objectKey = match ? match[1] : null;
        }

        if (!objectKey) {
            return {
                statusCode: 400,
                headers: {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                },
                body: JSON.stringify({
                    error: 'Missing object key',
                    message: 'Object key is required in the path: /download/{key}',
                }),
            };
        }

        // Decode URL-encoded key (handles special characters and spaces)
        const decodedKey = decodeURIComponent(objectKey);
        console.log('Looking for object:', decodedKey);

        // Check if object exists
        try {
            const headCommand = new HeadObjectCommand({
                Bucket: BUCKET_NAME,
                Key: decodedKey,
            });
            await s3Client.send(headCommand);
            console.log('Object exists');
        } catch (headError) {
            if (headError.name === 'NotFound' || headError.$metadata?.httpStatusCode === 404) {
                return {
                    statusCode: 404,
                    headers: {
                        'Content-Type': 'application/json',
                        'Access-Control-Allow-Origin': '*',
                    },
                    body: JSON.stringify({
                        error: 'Object not found',
                        message: `The requested object '${decodedKey}' does not exist`,
                    }),
                };
            }
            // If it's a permission error or other error, continue to generate URL
            console.warn('HeadObject check failed:', headError.message);
        }

        // Generate pre-signed URL for download
        const command = new GetObjectCommand({
            Bucket: BUCKET_NAME,
            Key: decodedKey,
        });

        const downloadUrl = await getSignedUrl(s3Client, command, {
            expiresIn: DOWNLOAD_EXPIRATION,
        });

        console.log('Generated pre-signed URL, returning 307 redirect');

        // Return HTTP 307 redirect
        return {
            statusCode: 307,
            headers: {
                'Location': downloadUrl,
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Access-Control-Allow-Origin': '*',
            },
            body: '',
        };

    } catch (error) {
        console.error('Error generating download URL:', error);

        return {
            statusCode: 500,
            headers: {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
            },
            body: JSON.stringify({
                error: 'Failed to generate download URL',
                message: error.message,
            }),
        };
    }
};
