import { sqliteTable, text, integer, check } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
export const members = sqliteTable('members', {
  id: text('id').primaryKey(), slot: integer('slot').notNull().unique(), name: text('name').notNull(),
  email: text('email').notNull(), availableStart: text('available_start').notNull().default('09:00'),
  availableEnd: text('available_end').notNull().default('22:00'),
  freeUntil: text('free_until').notNull().default(''),
}, t=>[check('two_members_only', sql`${t.slot} IN (1,2)`)]);
export const events = sqliteTable('events', {
  id: text('id').primaryKey(), ownerId:text('owner_id').notNull().references(()=>members.id),
  title:text('title').notNull(), date:text('date').notNull(), start:text('start').notNull(), end:text('end').notNull(),
  category:text('category').notNull(), notes:text('notes').notNull().default(''), visibility:text('visibility').notNull().default('details'),
  shared:integer('shared').notNull().default(0), revision:integer('revision').notNull().default(1),
  repeatRule:text('repeat_rule').notNull().default('none'), repeatUntil:text('repeat_until').notNull().default(''),
  reminderMinutes:integer('reminder_minutes').notNull().default(15),
  invitationStatus:text('invitation_status').notNull().default('none'),
  proposedDate:text('proposed_date').notNull().default(''), proposedStart:text('proposed_start').notNull().default(''), proposedEnd:text('proposed_end').notNull().default(''), proposalBy:text('proposal_by').notNull().default(''),
});

export const tasks=sqliteTable('tasks',{
 id:text('id').primaryKey(),title:text('title').notNull(),createdBy:text('created_by').notNull().references(()=>members.id),
 assignee:text('assignee').notNull().references(()=>members.id),due:text('due').notNull().default(''),done:integer('done').notNull().default(0),revision:integer('revision').notNull().default(1),
});
export const comments=sqliteTable('comments',{
 id:text('id').primaryKey(),eventId:text('event_id').notNull().references(()=>events.id,{onDelete:'cascade'}),ownerId:text('owner_id').notNull().references(()=>members.id),body:text('body').notNull(),createdAt:text('created_at').notNull(),
});
export const milestones=sqliteTable('milestones',{
 id:text('id').primaryKey(),title:text('title').notNull(),date:text('date').notNull(),calendar:text('calendar').notNull().default('persian'),annual:integer('annual').notNull().default(1),ownerId:text('owner_id').notNull().references(()=>members.id),
});

export const loginLimits=sqliteTable('login_limits',{key:text('key').primaryKey(),attempts:integer('attempts').notNull().default(0),window:integer('window').notNull()});
