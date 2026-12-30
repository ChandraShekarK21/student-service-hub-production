require('dotenv').config();

const dns = require('dns');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { randomBytes } = require('crypto');
const Student = require('../models/Student');

dns.setServers(['8.8.8.8', '8.8.4.4']);

const execute = process.argv.includes('--execute');
const approval = process.env.RESET_PASSWORD_APPROVAL;
const outputPath = process.env.RESET_PASSWORD_OUTPUT;

const securePassword = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@$%*';
  const bytes = randomBytes(32);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
};

const isInsideRepository = (target) => {
  const repositoryRoot = path.resolve(__dirname, '..', '..');
  const relative = path.relative(repositoryRoot, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

const reset = async () => {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
  if (execute && approval !== 'RESET_PREDICTABLE_PASSWORDS') {
    throw new Error('Execution requires RESET_PASSWORD_APPROVAL=RESET_PREDICTABLE_PASSWORDS');
  }
  if (execute && !outputPath) {
    throw new Error('Execution requires RESET_PASSWORD_OUTPUT outside the repository');
  }

  const resolvedOutput = outputPath ? path.resolve(outputPath) : null;
  if (resolvedOutput && isInsideRepository(resolvedOutput)) {
    throw new Error('RESET_PASSWORD_OUTPUT must be outside the repository');
  }

  await mongoose.connect(process.env.MONGO_URI);
  const students = await Student.find({}, '_id rollNo password firstLogin tokenVersion').lean();
  const affected = [];

  for (const student of students) {
    if (await bcrypt.compare(student.rollNo, student.password)) {
      affected.push(student);
    }
  }

  console.log(`Checked ${students.length} student account(s).`);
  console.log(`Affected accounts: ${affected.length}.`);

  if (!execute) {
    affected.forEach((student) => console.log(`DRY-RUN affected: ${student.rollNo}`));
    console.log('Dry run complete. No database records were changed.');
    return;
  }

  const credentials = [];
  const session = await mongoose.startSession();
  for (const student of affected) {
    const temporaryPassword = securePassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);

    credentials.push({
      rollNo: student.rollNo,
      temporaryPassword,
      passwordHash,
      student,
    });
  }

  let credentialsWritten = false;
  try {
    await session.withTransaction(async () => {
      for (const credential of credentials) {
        const result = await Student.updateOne(
          {
            _id: credential.student._id,
            password: credential.student.password,
          },
          {
            $set: {
              password: credential.passwordHash,
              firstLogin: true,
            },
            $inc: {
              tokenVersion: 1,
            },
          },
          { session }
        );

        if (result.matchedCount !== 1 || result.modifiedCount !== 1) {
          throw new Error(`Concurrent account change detected for ${credential.student.rollNo}`);
        }
      }

      fs.writeFileSync(
        resolvedOutput,
        JSON.stringify(credentials.map(({ rollNo, temporaryPassword }) => ({
          rollNo,
          temporaryPassword,
        })), null, 2),
        {
          encoding: 'utf8',
          mode: 0o600,
          flag: 'wx',
        }
      );
      credentialsWritten = true;
    });
  } catch (error) {
    if (credentialsWritten && fs.existsSync(resolvedOutput)) {
      fs.unlinkSync(resolvedOutput);
    }
    throw error;
  } finally {
    await session.endSession();
  }
  console.log(`Reset complete for ${credentials.length} account(s).`);
  console.log('Credentials were written outside the repository. Passwords were not printed.');
};

reset()
  .catch((error) => {
    console.error('Password reset failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
