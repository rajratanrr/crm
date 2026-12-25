import { z } from 'zod';

export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm for shoot times').optional().nullable().or(z.literal(''));
export const requirementsSchema = z.array(z.object({
  role: z.string().trim().min(1).max(100),
  count: z.number().int().min(1).max(1000),
}));

export const createEventSchema = z.object({
  customerId: z.string().uuid('Invalid customer ID'),
  projectId: z.string().uuid().optional().nullable().or(z.literal('')),
  eventCode: z.string().optional().nullable(),
  eventName: z.string().min(1, 'Event name is required').max(200),
  eventType: z.enum(['WEDDING','PRE_WEDDING','ENGAGEMENT','RECEPTION','HALDI','MEHENDI','SANGEET','BIRTHDAY','CORPORATE','FASHION','OTHER']),
  startDate: z.string().min(1, 'Start date is required'),
  endDate: z.string().optional().nullable(),
  startTime: timeSchema,
  endTime: timeSchema,
  requirements: requirementsSchema.optional(),
  venue: z.string().max(250).optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  guestCount: z.number().int().min(0).optional().nullable(),
  status: z.enum(['UPCOMING','IN_PROGRESS','COMPLETED','CANCELLED']).optional(),
  specialRequirements: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  subEvents: z.array(z.object({
    name: z.string().min(1).max(150),
    date: z.string().optional().nullable(),
    startTime: z.string().optional().nullable(),
    endTime: z.string().optional().nullable(),
    venue: z.string().max(250).optional().nullable(),
    notes: z.string().optional().nullable(),
  })).optional(),
});

export const updateEventSchema = createEventSchema.partial();

export const createAssignmentSchema = z.object({
  employeeId: z.string().uuid(),
  role: z.string().max(1000).optional().nullable(),
  callTime: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const assignmentRole = z.string().trim().min(1).max(1000);
export const createAssignmentsSchema = z.object({
  assignments: z.array(createAssignmentSchema.extend({
    role: assignmentRole,
    // An explicit null means a new booking. Older clients omit this field.
    previous: z.object({
      id: z.string().min(1),
      role: z.string().nullable(),
      notes: z.string().nullable(),
    }).nullable().optional(),
  })).min(1),
}).refine(data => new Set(data.assignments.map(a => a.employeeId)).size === data.assignments.length, 'Select each employee only once');

export type SaveAssignmentsInput = z.infer<typeof createAssignmentsSchema>;
export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
