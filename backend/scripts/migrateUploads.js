require('dotenv').config();

const mongoose = require('mongoose');
const dns = require('dns');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { createHash } = require('crypto');

const Upload = require('../models/Upload');

const {
  uploadFile,
  downloadFile
} = require('../services/storageService');

// Workaround for the local Atlas DNS issue
dns.setServers(['8.8.8.8', '8.8.4.4']);

const mode = process.argv[2];

const uploadDir = path.join(
  __dirname, '..', 'uploads', 'general'
);

const backupDir = path.join(
  os.homedir(),
  'Documents',
  'StudentServiceHub_Uploads_Backup',
  'general'
);

const manifestPath = path.join(
  os.homedir(),
  'Documents',
  'StudentServiceHub_Migration_Manifest.json'
);

const hash = (buffer) =>
  createHash('sha256').update(buffer).digest('hex');

const getMimeType = (filename) => {
  const types = {
    '.pdf': 'application/pdf',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.ppt': 'application/vnd.ms-powerpoint',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  };

  const type = types[path.extname(filename).toLowerCase()];

  if (!type) {
    throw new Error(`Unsupported file type: ${filename}`);
  }

  return type;
};

async function verifyCloud(item) {
  const result = await downloadFile(item.newPath);

  if (hash(result.buffer) !== item.sha256) {
    throw new Error(`Cloud hash mismatch: ${item.filename}`);
  }
}

async function main() {
  if (!['--dry-run', '--upload', '--commit'].includes(mode)) {
    throw new Error('Specify --dry-run, --upload or --commit');
  }

  await mongoose.connect(process.env.MONGO_URI);

  console.log('MongoDB connected');

  if (mongoose.connection.name !== 'campus_stationery') {
    throw new Error('Unexpected database name');
  }

  if (mode === '--dry-run') {
    const records = await Upload.find({}).lean();

    if (records.length !== 19) {
      throw new Error(`Expected 19 records, found ${records.length}`);
    }

    const manifest = [];
    const filenames = new Set();

    for (const record of records) {
      const filename = path.win32.basename(record.filePath);

      if (filenames.has(filename)) {
        throw new Error(`Duplicate filename: ${filename}`);
      }

      filenames.add(filename);

      const localPath = path.join(uploadDir, filename);
      const backupPath = path.join(backupDir, filename);

      const buffer = fs.readFileSync(localPath);
      const backupBuffer = fs.readFileSync(backupPath);

      if (buffer.length > 10 * 1024 * 1024) {
        throw new Error(`File exceeds limit: ${filename}`);
      }

      if (hash(buffer) !== hash(backupBuffer)) {
        throw new Error(`Backup mismatch: ${filename}`);
      }

      manifest.push({
        id: String(record._id),
        filename,
        oldPath: record.filePath,
        newPath: `general/${record._id}-${filename}`,
        mimeType: getMimeType(filename),
        sha256: hash(buffer),
        size: buffer.length
      });

      console.log(`MATCHED: ${filename}`);
    }

    fs.writeFileSync(
      manifestPath,
      JSON.stringify(manifest, null, 2),
      { flag: 'wx' }
    );

    console.log('\nDRY RUN SUCCESS');
    console.log(`Matched records: ${manifest.length}`);
    console.log(`Manifest: ${manifestPath}`);
    console.log('No MongoDB or Supabase data modified');

    return;
  }

  const manifest = JSON.parse(
    fs.readFileSync(manifestPath, 'utf8')
  );

  if (manifest.length !== 19) {
    throw new Error('Invalid manifest record count');
  }

  if (mode === '--upload') {
    for (const item of manifest) {
      const record = await Upload.findById(item.id).lean();

      if (!record || record.filePath !== item.oldPath) {
        throw new Error(`Database reference changed: ${item.filename}`);
      }

      const buffer = fs.readFileSync(
        path.join(uploadDir, item.filename)
      );

      if (hash(buffer) !== item.sha256) {
        throw new Error(`Local file changed: ${item.filename}`);
      }

      try {
        await uploadFile(
          item.newPath,
          buffer,
          item.mimeType
        );
      } catch (error) {
        // An existing identical object is safe to reuse.
        // Never overwrite an existing object.
        await verifyCloud(item);
      }

      await verifyCloud(item);

      console.log(`UPLOADED AND VERIFIED: ${item.filename}`);
    }

    console.log('\nUPLOAD SUCCESS');
    console.log('All 19 cloud files verified');
    console.log('MongoDB references unchanged');

    return;
  }

  if (mode === '--commit') {
    // Verify every cloud file before changing MongoDB.
    for (const item of manifest) {
      await verifyCloud(item);

      const record = await Upload.findById(item.id).lean();

      if (
        !record ||
        ![item.oldPath, item.newPath].includes(record.filePath)
      ) {
        throw new Error(`Unexpected reference: ${item.filename}`);
      }
    }

    const session = await mongoose.startSession();

    try {
      await session.withTransaction(async () => {
        for (const item of manifest) {
          const result = await Upload.collection.updateOne(
            {
              _id: new mongoose.Types.ObjectId(item.id),
              filePath: {
                $in: [item.oldPath, item.newPath]
              }
            },
            {
              $set: { filePath: item.newPath }
            },
            { session }
          );

          if (result.matchedCount !== 1) {
            throw new Error(`Update failed: ${item.filename}`);
          }
        }
      });
    } finally {
      await session.endSession();
    }

    console.log('\nCOMMIT SUCCESS');
    console.log('All 19 MongoDB references updated');
    console.log('Original paths retained in manifest');
  }
}

main()
  .catch((error) => {
    console.error('Migration stopped:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });