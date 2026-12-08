// One migration creates the whole shared ERP database.
exports.up = async function up(knex) {
  await knex.schema.createTable('users', (t) => {
    t.increments('id').primary();
    t.string('username', 50).notNullable().unique();
    t.string('password_hash', 100).notNullable();
    t.string('full_name', 100).notNullable();
    t.string('role', 20).notNullable(); // manager | staff
    t.boolean('active').notNullable().defaultTo(true); // inactive users cannot sign in or be assigned tasks
    t.timestamp('created_at', { useTz: false }).defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('sessions', (t) => {
    t.string('sid', 255).primary();
    t.text('sess').notNullable();
    t.bigInteger('expires').notNullable().index();
  });

  await knex.schema.createTable('customers', (t) => {
    t.increments('id').primary();
    t.string('name', 150).notNullable();
    t.string('company', 150);
    t.string('phone', 10).notNullable();
    t.string('email', 150).notNullable();
    t.string('city', 80).notNullable();
    t.string('preferred_language', 2).notNullable().defaultTo('ar'); // ar | en - language of WhatsApp messages
    t.timestamp('created_at', { useTz: false }).defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('equipment', (t) => {
    t.increments('id').primary();
    t.string('name', 150).notNullable().unique(); // English name
    t.string('name_ar', 150); // Arabic name (shown in Arabic mode and Arabic WhatsApp messages)
    t.string('category', 50).notNullable();
    t.integer('total_qty').notNullable();
    t.decimal('daily_rate', 12, 2).notNullable();
    t.text('condition_notes');
    t.timestamp('created_at', { useTz: false }).defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('bookings', (t) => {
    t.increments('id').primary();
    t.integer('customer_id').unsigned().notNullable().references('id').inTable('customers').onDelete('RESTRICT');
    t.string('event_type', 50).notNullable();
    t.string('event_location', 200).notNullable();
    t.date('start_date').notNullable();
    t.date('end_date').notNullable();
    t.string('status', 20).notNullable().defaultTo('Confirmed'); // Confirmed, Out, Returned, Closed, Cancelled
    t.text('notes');
    t.integer('created_by').unsigned().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: false }).defaultTo(knex.fn.now());
    t.timestamp('updated_at', { useTz: false }).defaultTo(knex.fn.now());
    t.index(['status']);
    t.index(['start_date', 'end_date']);
  });

  await knex.schema.createTable('booking_items', (t) => {
    t.increments('id').primary();
    t.integer('booking_id').unsigned().notNullable().references('id').inTable('bookings').onDelete('CASCADE');
    t.integer('equipment_id').unsigned().notNullable().references('id').inTable('equipment').onDelete('RESTRICT');
    t.integer('qty').notNullable();
    t.integer('days').notNullable();
    t.decimal('daily_rate', 12, 2).notNullable(); // price snapshot at booking time
    t.decimal('line_total', 12, 2).notNullable();
    t.index(['equipment_id']);
  });

  await knex.schema.createTable('invoices', (t) => {
    t.increments('id').primary();
    t.integer('booking_id').unsigned().notNullable().unique().references('id').inTable('bookings').onDelete('CASCADE');
    t.date('issue_date').notNullable();
    t.decimal('subtotal', 12, 2).notNullable();
    t.decimal('vat_amount', 12, 2).notNullable();
    t.decimal('damage_amount', 12, 2).notNullable().defaultTo(0);
    t.decimal('total', 12, 2).notNullable();
    t.decimal('deposit_amount', 12, 2).notNullable(); // 30% of subtotal, rounded to nearest 10 SAR
    t.decimal('amount_paid', 12, 2).notNullable().defaultTo(0);
    t.string('payment_status', 20).notNullable().defaultTo('Unpaid'); // Unpaid, Partially paid, Paid
    t.string('deposit_status', 20).notNullable().defaultTo('Held'); // Held, Refunded, Deducted
    t.timestamp('created_at', { useTz: false }).defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('payments', (t) => {
    t.increments('id').primary();
    t.integer('invoice_id').unsigned().notNullable().references('id').inTable('invoices').onDelete('CASCADE');
    t.decimal('amount', 12, 2).notNullable();
    t.string('method', 30).notNullable();
    t.string('note', 200);
    t.timestamp('paid_at', { useTz: false }).defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('logistics_tasks', (t) => {
    t.increments('id').primary();
    t.integer('booking_id').unsigned().notNullable().references('id').inTable('bookings').onDelete('CASCADE');
    t.string('type', 30).notNullable(); // Delivery & setup | Pickup
    t.date('scheduled_date').notNullable();
    t.string('assigned_staff', 100);
    t.string('status', 20).notNullable().defaultTo('Pending'); // Pending, Done, Cancelled
    t.timestamp('completed_at', { useTz: false });
    t.timestamp('created_at', { useTz: false }).defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('notifications', (t) => {
    t.increments('id').primary();
    t.integer('customer_id').unsigned().notNullable().references('id').inTable('customers').onDelete('CASCADE');
    t.integer('booking_id').unsigned().references('id').inTable('bookings').onDelete('CASCADE');
    t.text('message').notNullable();
    t.string('channel', 20).notNullable().defaultTo('WhatsApp');
    t.string('status', 20).notNullable().defaultTo('Queued'); // Queued, Sent
    t.timestamp('created_at', { useTz: false }).defaultTo(knex.fn.now());
    t.timestamp('sent_at', { useTz: false });
  });
};

exports.down = async function down(knex) {
  for (const table of ['notifications', 'logistics_tasks', 'payments', 'invoices', 'booking_items', 'bookings', 'equipment', 'customers', 'sessions', 'users']) {
    await knex.schema.dropTableIfExists(table);
  }
};
