const express = require('express');
const { body } = require('express-validator');
const rateLimit = require('express-rate-limit');
const { studentLogin, studentChangePassword, adminLogin } = require('../controllers/authController');

const router = express.Router();
const failedLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { message: 'Too many login attempts. Please try again later.' },
});
const studentLoginLimiter = failedLoginLimiter;
const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { message: 'Too many login attempts. Please try again later.' },
});
const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many password change attempts. Please try again later.' },
});

router.post(
  '/student/login',
  studentLoginLimiter,
  [body('rollNo').notEmpty().withMessage('Roll number required'), body('password').notEmpty().withMessage('Password required')],
  studentLogin
);

router.post(
  '/student/change-password',
  passwordChangeLimiter,
  [
    body('rollNo').notEmpty(),
    body('currentPassword').notEmpty(),
    body('newPassword').isLength({ min: 12 }).withMessage('New password must be at least 12 characters'),
  ],
  studentChangePassword
);

router.post(
  '/admin/login',
  adminLoginLimiter,
  [body('username').notEmpty(), body('password').notEmpty()],
  adminLogin
);

module.exports = router;
