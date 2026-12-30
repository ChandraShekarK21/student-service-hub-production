require('dotenv').config();

const dns = require('dns');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Admin = require('../models/Admin');

dns.setServers(['8.8.8.8', '8.8.4.4']);

const TARGET_USERNAME = 'stationery-admin';
const execute = process.argv.includes('--execute');
const approval = process.env.RESET_ADMIN_PASSWORD_APPROVAL;

const hiddenInput = (prompt) => new Promise((resolve, reject) => {
  const input = process.stdin;
  const output = process.stdout;
  let password = '';

  output.write(prompt);
  input.setRawMode(true);
  input.resume();
  input.setEncoding('utf8');

  const cleanup = () => {
    input.removeListener('data', onData);
    input.setRawMode(false);
    input.pause();
  };
  const onData = (chunk) => {
    const character = chunk.toString();

    if (character === '\u0003') {
      cleanup();
      output.write('\n');
      reject(new Error('Cancelled'));
      return;
    }
    if (character === '\r' || character === '\n') {
      cleanup();
      output.write('\n');
      resolve(password);
      return;
    }
    if (character === '\u007f' || character === '\b') {
      password = password.slice(0, -1);
      return;
    }

    password += character;
  };

  input.on('data', onData);
});

const validatePassword = (password) => {
  if (password.length < 16) throw new Error('Password must be at least 16 characters');
  if (!/[a-z]/.test(password)) throw new Error('Password must include a lowercase letter');
  if (!/[A-Z]/.test(password)) throw new Error('Password must include an uppercase letter');
  if (!/[0-9]/.test(password)) throw new Error('Password must include a number');
  if (!/[^A-Za-z0-9]/.test(password)) throw new Error('Password must include a symbol');
};

const reset = async () => {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
  if (execute && approval !== 'RESET_ADMIN_PASSWORD') {
    throw new Error('Execution requires RESET_ADMIN_PASSWORD_APPROVAL=RESET_ADMIN_PASSWORD');
  }

  await mongoose.connect(process.env.MONGO_URI);
  const admin = await Admin.findOne({ username: TARGET_USERNAME })
    .select('_id username password role tokenVersion')
    .lean();

  if (!admin) throw new Error(`Target account not found: ${TARGET_USERNAME}`);

  console.log(`Target account: ${TARGET_USERNAME}`);
  console.log(`Admin ID: ${admin._id}`);

  if (!execute) {
    console.log('Dry run complete. No database records were changed.');
    return;
  }

  const password = await hiddenInput('Enter new admin password: ');
  validatePassword(password);
  const confirmation = await hiddenInput('Confirm new admin password: ');
  if (password !== confirmation) throw new Error('Password confirmation does not match');

  const passwordHash = await bcrypt.hash(password, 12);
  const result = await Admin.updateOne(
    { _id: admin._id, username: TARGET_USERNAME, password: admin.password },
    {
      $set: { password: passwordHash },
      $inc: { tokenVersion: 1 },
    }
  );

  if (result.matchedCount !== 1 || result.modifiedCount !== 1) {
    throw new Error('Concurrent admin account change detected');
  }

  console.log('Admin password reset complete.');
  console.log('Existing admin sessions were invalidated.');
};

reset()
  .catch((error) => {
    console.error('Admin password reset failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
