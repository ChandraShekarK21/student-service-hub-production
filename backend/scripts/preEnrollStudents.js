require('dotenv').config();

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { randomBytes } = require('crypto');
const Student = require('../models/Student');

const inputPath = process.env.PRE_ENROLL_FILE;
const outputPath = process.env.PRE_ENROLL_OUTPUT;
const requiredHeaders = ['rollNo', 'name', 'department', 'email', 'mobile'];
const rollNoPattern = /^1601-24-749-00[1-9]$|^1601-24-749-0[1-4][0-9]$|^1601-24-749-050$/;

const isInsideRepository = (target) => {
  const repositoryRoot = path.resolve(__dirname, '..', '..');
  const relative = path.relative(repositoryRoot, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

const parseCsv = (content) => {
  const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map((value) => value.trim());
  const missingHeaders = requiredHeaders.filter((header) => !headers.includes(header));
  if (missingHeaders.length) throw new Error(`Missing CSV headers: ${missingHeaders.join(', ')}`);

  return lines.slice(1).map((line) => {
    const values = line.split(',').map((value) => value.trim());
    if (values.length !== headers.length) throw new Error('CSV row column count does not match headers');
    return headers.reduce((record, header, index) => {
      record[header] = values[index] || '';
      return record;
    }, {});
  });
};

const temporaryPassword = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@$%*';
  const bytes = randomBytes(32);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
};

const preEnroll = async () => {
  if (!inputPath) throw new Error('PRE_ENROLL_FILE is required');
  if (process.env.DEMO_MODE === 'true') throw new Error('Pre-enrollment is disabled in demo mode');
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
  if (!outputPath) throw new Error('PRE_ENROLL_OUTPUT must be set outside the repository');

  const resolvedOutput = path.resolve(outputPath);
  if (isInsideRepository(resolvedOutput)) throw new Error('PRE_ENROLL_OUTPUT must be outside the repository');

  const records = parseCsv(fs.readFileSync(inputPath, 'utf8'));
  if (!records.length) throw new Error('No pre-enrollment records found');

  const seenRollNumbers = new Set();
  for (const record of records) {
    const rollNo = String(record.rollNo || '').trim();
    if (!rollNoPattern.test(rollNo)) throw new Error(`Invalid roll number format: ${rollNo}`);
    if (seenRollNumbers.has(rollNo)) throw new Error(`Duplicate roll number in CSV: ${rollNo}`);
    seenRollNumbers.add(rollNo);
  }

  await mongoose.connect(process.env.MONGO_URI);

  const credentials = [];
  const existing = await Student.find({
    rollNo: { $in: [...seenRollNumbers] },
  }).select('rollNo').lean();
  const existingRollNumbers = new Set(existing.map((student) => student.rollNo));
  const newRecords = records.filter((record) => !existingRollNumbers.has(record.rollNo));

  const session = await mongoose.startSession();
  const temporaryOutput = `${resolvedOutput}.tmp-${process.pid}`;
  let transactionCommitted = false;
  try {
    await session.withTransaction(async () => {
      for (const record of newRecords) {
        const password = temporaryPassword();
        const hashedPassword = await bcrypt.hash(password, 12);

        await Student.create([{
          rollNo: record.rollNo,
          name: record.name,
          department: record.department,
          email: record.email,
          mobile: record.mobile,
          password: hashedPassword,
          firstLogin: true,
        }], { session });

        credentials.push({ rollNo: record.rollNo, temporaryPassword: password });
      }

      fs.writeFileSync(
        temporaryOutput,
        JSON.stringify(credentials, null, 2),
        { mode: 0o600, flag: 'wx' }
      );
    });
    transactionCommitted = true;
    fs.renameSync(temporaryOutput, resolvedOutput);
  } finally {
    if (!transactionCommitted && fs.existsSync(temporaryOutput)) {
      fs.unlinkSync(temporaryOutput);
    }
    await session.endSession();
  }

  console.log(`Pre-enrollment complete. ${credentials.length} new student account(s) created.`);
  console.log(`Temporary credentials written outside the repository. Distribute securely and delete afterward.`);
};

preEnroll()
  .catch((error) => {
    console.error('Pre-enrollment failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
