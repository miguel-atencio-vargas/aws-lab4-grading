const express = require('express');
const serverless = require('serverless-http');
const AWS = require('aws-sdk');

const app = express();
const s3 = new AWS.S3();

// Environment variables
const BUCKET_NAME = process.env.BUCKET_NAME;
const DOWNLOAD_EXPIRATION = parseInt(process.env.DOWNLOAD_EXPIRATION || '3600', 10); // 1 hour

/**
 * GET /download/{key+}
 * Generate a pre-signed URL for downloading a file and redirect to it
 * 
 * Path parameter:
 *   key: The S3 object key (can include slashes)
 * 
 * Response:
 *   HTTP 307 Temporary Redirect with Location header pointing to pre-signed URL
 * 
 * Status Code Justification:
 * Using 307 (Temporary Redirect) because:
 * - It explicitly preserves the HTTP method (GET in this case)
 * - It's semantically correct for temporary URLs (pre-signed URLs expire)
 * - More explicit than 302 about the temporary nature and method preservation
 * - Prevents potential issues with clients changing request methods
 */
app.get('/download/*', async (req, res) => {
    try {
        // Extract the object key from the path
        // The path will be /download/{key}, so we remove the /download/ prefix
        const fullPath = req.path;
        const objectKey = fullPath.replace(/^\/download\//, '');

        if (!objectKey) {
            return res.status(400).json({
                error: 'Missing object key',
                message: 'Object key is required in the path: /download/{key}',
            });
        }

        // Decode URL-encoded key (handles special characters and spaces)
        const decodedKey = decodeURIComponent(objectKey);

        // Optional: Check if object exists (can be skipped to reduce latency)
        try {
            await s3.headObject({
                Bucket: BUCKET_NAME,
                Key: decodedKey,
            }).promise();
        } catch (headError) {
            if (headError.code === 'NotFound') {
                return res.status(404).json({
                    error: 'Object not found',
                    message: `The requested object '${decodedKey}' does not exist`,
                });
            }
            // If it's a permission error or other error, we'll still try to generate the URL
            console.warn('HeadObject check failed:', headError.message);
        }

        // Generate pre-signed URL for GET operation
        const params = {
            Bucket: BUCKET_NAME,
            Key: decodedKey,
            Expires: DOWNLOAD_EXPIRATION,
        };

        const downloadUrl = await s3.getSignedUrlPromise('getObject', params);

        // Return HTTP 307 redirect with Location header
        res.status(307)
            .set('Location', downloadUrl)
            .set('Cache-Control', 'no-cache, no-store, must-revalidate')
            .send();

    } catch (error) {
        console.error('Error generating download URL:', error);

        res.status(500).json({
            error: 'Failed to generate download URL',
            message: error.message,
        });
    }
});

// Health check endpoint
app.get('/health', (req, res) => {
    res.status(200).json({ status: 'healthy' });
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({
        error: 'Internal server error',
        message: err.message,
    });
});

// Export the serverless handler
module.exports.handler = serverless(app);
