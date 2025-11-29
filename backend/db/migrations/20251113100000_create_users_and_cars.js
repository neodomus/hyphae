exports.up = async function up(knex) {
  await knex.schema.createTable('users', (table) => {
    table.increments('id').primary();
    table.string('name').notNullable();
    table.string('email').notNullable().unique();
    table.timestamps(true, true);
  });

  await knex.schema.createTable('brands', (table) => {
    table.increments('id').primary();
    table.string('name').notNullable().unique();
    table.timestamps(true, true);
  });

  await knex.schema.createTable('cars', (table) => {
    table.increments('id').primary();
    table
      .integer('user_id')
      .unsigned()
      .notNullable()
      .references('id')
      .inTable('users')
      .onDelete('CASCADE');
    table
      .integer('brand_id')
      .unsigned()
      .notNullable()
      .references('id')
      .inTable('brands')
      .onDelete('CASCADE');
    table.string('model').notNullable();
    table.integer('year').notNullable();
    table.timestamps(true, true);
  });
};





exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('cars');
  await knex.schema.dropTableIfExists('users');
};
