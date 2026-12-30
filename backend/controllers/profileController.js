const Student = require('../models/Student');
const { randomUUID } = require('crypto');
const {
  uploadFile,
  deleteFile
} = require('../services/storageService');

const getProfile = async (req, res) => {
  const student = await Student.findById(req.student._id).select('-password');
  if (!student) return res.status(404).json({ message: 'Student not found' });
  res.json(student);
};


const uploadProfileImage = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({
      message: 'File is required'
    });
  }

  let storedPath;
  let updated = false;

  try {
    const student = await Student.findById(req.student._id);

    if (!student) {
      return res.status(404).json({
        message: 'Student not found'
      });
    }

    const oldPath = student.profileImage;

    const extension =
      req.file.mimetype === 'image/png' ? '.png' : '.jpg';

    const objectPath =
      `profiles/${student._id}/${randomUUID()}${extension}`;

    storedPath = await uploadFile(
      objectPath,
      req.file.buffer,
      req.file.mimetype
    );

    const updatedStudent = await Student.findByIdAndUpdate(
      student._id,
      { profileImage: storedPath },
      { new: true }
    ).select('-password');

    if (!updatedStudent) {
      throw new Error('Student not found during update');
    }

    updated = true;

    if (oldPath && oldPath.startsWith(`profiles/${student._id}/`)) {
      try {
        await deleteFile(oldPath);
      } catch (cleanupError) {
        console.error('Old profile cleanup error:', cleanupError);
      }
    }

    res.json(updatedStudent);

  } catch (error) {
    if (storedPath && !updated) {
      try {
        await deleteFile(storedPath);
      } catch (cleanupError) {
        console.error('Profile cleanup error:', cleanupError);
      }
    }

    console.error('Profile upload error:', error);

    res.status(500).json({
      message: 'Failed to upload profile image'
    });
  }
};

const updateProfile = async (req, res) => {
  const updates = {};
  const allowed = ['name', 'department', 'email', 'mobile'];
  for (const key of allowed) {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  }

  const student = await Student.findByIdAndUpdate(req.student._id, updates, { new: true }).select('-password');
  res.json(student);
};
/*
const uploadProfileImage = async (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'File is required' });
  const path = req.file.path;
  const student = await Student.findByIdAndUpdate(req.student._id, { profileImage: path }, { new: true }).select('-password');
  res.json(student);
};*/

module.exports = { getProfile, updateProfile, uploadProfileImage };
