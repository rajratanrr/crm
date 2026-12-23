import { authenticate, authorize } from './middleware/auth';
import accessRoutes from './access/routes';
import express from 'express';
import cors from 'cors';
import { config } from './config';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';

// Import routes
import authRoutes from './routes/auth.routes';
import customerRoutes from './routes/customer.routes';
import leadRoutes from './routes/lead.routes';
import projectRoutes from './routes/project.routes';
import eventRoutes from './routes/event.routes';
import packageRoutes from './routes/package.routes';
import contractRoutes from './routes/contract.routes';
import paymentRoutes from './routes/payment.routes';
import invoiceRoutes from './routes/invoice.routes';
import employeeRoutes from './routes/employee.routes';
import taskRoutes from './routes/task.routes';
import deliverableRoutes from './routes/deliverable.routes';
import interactionRoutes from './routes/interaction.routes';
import dashboardRoutes from './routes/dashboard.routes';
import reportRoutes from './routes/report.routes';
import notificationRoutes from './routes/notification.routes';
import searchRoutes from './routes/search.routes';
import modelRoutes from './routes/model.routes';
import garmentRoutes from './routes/garment.routes';
import bookingRoutes from './routes/booking.routes';
import attendanceRoutes from './routes/attendance.routes';
import expenseRoutes from './routes/expense.routes';
import fashionExtraRoutes from './routes/fashion.routes';

import helmet from 'helmet';
import hpp from 'hpp';
import { sanitizeInputs } from './middleware/sanitizer';
import { globalLimiter, searchLimiter } from './middleware/rateLimiter';

const app = express();

// Trust Render reverse proxy for accurate client IP detection and rate limiting
app.set('trust proxy', 1);

// Disable technology disclosure header
app.disable('x-powered-by');

// Enhanced HTTP security headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  })
);

// Strict Whitelist CORS Configuration
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:5001',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5001',
  config.frontendUrl,
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      try {
        const host = new URL(origin).hostname;
        if (host.endsWith('.onrender.com') || host === 'localhost' || host === '127.0.0.1') {
          return callback(null, true);
        }
      } catch {
        // Invalid origin format
      }
      callback(new Error('Blocked by CORS policy: Origin not allowed.'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  })
);

// Body parser limits to prevent Heap Overflow DoS
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// HTTP Parameter Pollution Protection
app.use(hpp());

// XSS & Prototype Pollution Sanitizer
app.use(sanitizeInputs);

// Rate Limiting
app.use('/api', globalLimiter);
app.use('/api/search', searchLimiter);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ success: true, message: 'Photo Fashion Studio CRM API is running', timestamp: new Date().toISOString() });
});

// API Routes
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
app.use('/api/auth', authRoutes);
app.use('/api', authenticate);
// Legacy screens aggregate contacts, payments and nested writes. Employees only
// use the explicit, scoped workspace API. New legacy routes inherit this gate.
app.use('/api/access', accessRoutes);
app.use('/api', authorize('OWNER'));
app.use('/api/customers', customerRoutes);
app.use('/api/clients', customerRoutes); // Alias for CRM Clients
app.use('/api/leads', leadRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/models', modelRoutes);
app.use('/api/garments', garmentRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/fashion', fashionExtraRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/packages', packageRoutes);
app.use('/api/contracts', contractRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/deliverables', deliverableRoutes);
app.use('/api', interactionRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/search', searchRoutes);

// Error handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
