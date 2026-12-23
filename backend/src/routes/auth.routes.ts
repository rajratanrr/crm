import { Router } from 'express';
import {
  login,
  changeOwnerPassword,
  register,
  getMe,
  getUsers,
  toggleUserStatus,
  deleteUser,
  logout,
} from '../controllers/auth.controller';
import { authenticate, authorize } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { loginSchema, registerSchema, changePasswordSchema } from '../validators/auth.validator';
import { loginLimiter, registerLimiter } from '../middleware/rateLimiter';

const router = Router();

// Public auth routes with strict brute force protection
router.post('/login', loginLimiter, validate(loginSchema), login);

// Initial owner creation is restricted to the seed command.
router.post(
  '/register',
  registerLimiter,
  authenticate,
  authorize('OWNER'),
  validate(registerSchema),
  register
);

// Authenticated session routes
router.get('/me', authenticate, getMe);
router.post('/logout', authenticate, logout);
router.put(
  '/password',
  authenticate,
  authorize('OWNER'),
  loginLimiter,
  validate(changePasswordSchema),
  changeOwnerPassword
);

// Owner user management (prevents unauthorized user modification or deactivation)
router.get('/users', authenticate, authorize('OWNER'), getUsers);
router.patch('/users/:id/toggle', authenticate, authorize('OWNER'), toggleUserStatus);
router.delete('/users/:id', authenticate, authorize('OWNER'), deleteUser);

export default router;
