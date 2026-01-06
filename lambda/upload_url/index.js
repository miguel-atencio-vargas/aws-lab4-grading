const express = require('express');
const serverless = require('serverless-http');
const AWS = require('aws-sdk');
const { v4: uuidv4 } = require('uuid');

const app = express();
const s3 = new AWS.S3();

// Middleware to parse JSON bodies
app.use(express.json());

// Environment variables
const BUCKET_NAME = process.env.BUCKET_NAME;
const UPLOAD_EXPIRATION = parseInt(process.env.UPLOAD_EXPIRATION || '900', 10); // 15 minutes

/**
 * POST /upload
 * Generate a pre-signed URL for uploading a file to S3
 * 
 * Request body (all optional):
 * {
 *   "filename": "example.txt",
 *   "content_type": "text/plain",
 *   "metadata": {
 *     "key1": "value1",
 *     "key2": "value2"
 *   }
 * }
 * 
 * Response:
 * {
 *   "object_key": "uploads/uuid-timestamp-filename",
 *   "upload_url": "https://...",
 *   "expires_in": 900
 * }
 */
app.post('/upload', async (req, res) => {
  try {
    // Extract parameters from request body
    const { filename, content_type = 'application/octet-stream', metadata = {} } = req.body;

    // Generate unique object key
    const timestamp = Date.now();
    const uniqueId = uuidv4();
    const sanitizedFilename = filename ? filename.replace(/[^a-zA-Z0-9._-]/g, '_') : 'file';
    const objectKey = `uploads/${uniqueId}-${timestamp}-${sanitizedFilename}`;

    // Prepare S3 pre-signed URL parameters
    const params = {
      Bucket: BUCKET_NAME,
      Key: objectKey,
      Expires: UPLOAD_EXPIRATION,
      ContentType: content_type,
    };

    // Add metadata if provided
    if (Object.keys(metadata).length > 0) {
      params.Metadata = metadata;
    }

    // Generate pre-signed URL for PUT operation
    const uploadUrl = await s3.getSignedUrlPromise('putObject', params);

    // Return successful response
    res.status(200).json({
      object_key: objectKey,
      upload_url: uploadUrl,
      expires_in: UPLOAD_EXPIRATION,
      content_type: content_type,
    });

  } catch (error) {
    console.error('Error generating upload URL:', error);
    
    res.status(500).json({
      error: 'Failed to generate upload URL',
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
