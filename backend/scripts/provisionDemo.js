require('dotenv').config();

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const Admin = require('../models/Admin');
const Cart = require('../models/Cart');
const Counter = require('../models/Counter');
const Product = require('../models/Product');
const Student = require('../models/Student');

const DEMO_MODE = process.env.DEMO_MODE === 'true';
const DEMO_DATABASE_NAME = process.env.DEMO_DATABASE_NAME;
const DEMO_ADMIN_USERNAME = process.env.DEMO_ADMIN_USERNAME;
const DEMO_ADMIN_PASSWORD = process.env.DEMO_ADMIN_PASSWORD;
const DEMO_STUDENT_ROLL_NO = process.env.DEMO_STUDENT_ROLL_NO;
const DEMO_STUDENT_PASSWORD = process.env.DEMO_STUDENT_PASSWORD;

const requireDemoConfig = () => {
  const missing = [
    ['DEMO_DATABASE_NAME', DEMO_DATABASE_NAME],
    ['DEMO_ADMIN_USERNAME', DEMO_ADMIN_USERNAME],
    ['DEMO_ADMIN_PASSWORD', DEMO_ADMIN_PASSWORD],
    ['DEMO_STUDENT_ROLL_NO', DEMO_STUDENT_ROLL_NO],
    ['DEMO_STUDENT_PASSWORD', DEMO_STUDENT_PASSWORD],
  ].filter(([, value]) => !value);

  if (!DEMO_MODE || missing.length) {
    throw new Error(`Demo provisioning requires DEMO_MODE=true and: ${missing.map(([name]) => name).join(', ')}`);
  }
};

const provision = async () => {
  requireDemoConfig();

  const uri = new URL(process.env.MONGO_URI);
  uri.pathname = `/${DEMO_DATABASE_NAME}`;
  await mongoose.connect(uri.toString());

  const adminPassword = await bcrypt.hash(DEMO_ADMIN_PASSWORD, 12);
  const studentPassword = await bcrypt.hash(DEMO_STUDENT_PASSWORD, 12);

  await Admin.updateOne(
    { username: DEMO_ADMIN_USERNAME },
    { $set: { username: DEMO_ADMIN_USERNAME, password: adminPassword, role: 'admin' } },
    { upsert: true }
  );

  const student = await Student.findOneAndUpdate(
    { rollNo: DEMO_STUDENT_ROLL_NO },
    {
      $set: {
        rollNo: DEMO_STUDENT_ROLL_NO,
        name: 'Demo Student',
        department: 'Demo Department',
        email: 'demo.student@example.invalid',
        mobile: '0000000000',
        password: studentPassword,
        firstLogin: false,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  await Cart.updateOne(
    { studentId: student._id },
    { $setOnInsert: { studentId: student._id, products: [] } },
    { upsert: true }
  );

  await Product.updateOne(
    { name: 'Demo Notebook' },
    {
      $set: {
        name: 'Demo Notebook',
        description: 'Synthetic portfolio demo notebook',
        category: 'Demo',
        price: 25,
        stock: 10,
        minStock: 2,
        image: '',
      },
    },
    { upsert: true }
  );

  await Counter.updateOne(
    { _id: 'demo-provisioned' },
    { $set: { sequence: 1 } },
    { upsert: true }
  );

  console.log(`Demo data provisioned in ${DEMO_DATABASE_NAME}`);
  console.log('No existing database or cloud storage data was modified.');
};

provision()
  .catch((error) => {
    console.error('Demo provisioning failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
