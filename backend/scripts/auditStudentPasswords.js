require('dotenv').config();

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Student = require('../models/Student');

const audit = async () => {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');

  await mongoose.connect(process.env.MONGO_URI);
  const students = await Student.find({}, 'rollNo password firstLogin').lean();
  const predictable = [];

  for (const student of students) {
    if (await bcrypt.compare(student.rollNo, student.password)) {
      predictable.push({
        rollNo: student.rollNo,
        firstLogin: student.firstLogin,
      });
    }
  }

  console.log(`Checked ${students.length} student account(s).`);
  console.log(`Accounts using the predictable roll-number password: ${predictable.length}`);
  predictable.forEach(({ rollNo, firstLogin }) => {
    console.log(`${rollNo} | firstLogin=${firstLogin}`);
  });
};

audit()
  .catch((error) => {
    console.error('Password audit failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
