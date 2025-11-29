exports.seed = async function seed(knex) {
  await knex('cars').del();
  await knex('brands').del();
  await knex('users').del();

  const users = [
    { id: 1, name: 'Ana Silva', email: 'ana.silva@example.com' },
    { id: 2, name: 'Bruno Lima', email: 'bruno.lima@example.com' },
    { id: 3, name: 'Carla Souza', email: 'carla.souza@example.com' },
    { id: 4, name: 'Daniel Costa', email: 'daniel.costa@example.com' },
    { id: 5, name: 'Eduarda Nunes', email: 'eduarda.nunes@example.com' }
  ];

  await knex('users').insert(users);

  const brands = [
    { id: 1, name: 'Toyota' },
    { id: 2, name: 'Honda' },
    { id: 3, name: 'Ford' },
    { id: 4, name: 'Renault' },
    { id: 5, name: 'Chevrolet' },
    { id: 6, name: 'Volkswagen' },
    { id: 7, name: 'Fiat' },
    { id: 8, name: 'Jeep' },
    { id: 9, name: 'Hyundai' },
    { id: 10, name: 'Nissan' },
    { id: 11, name: 'Peugeot' },
    { id: 12, name: 'Citroen' },
    { id: 13, name: 'Audi' },
    { id: 14, name: 'BMW' },
    { id: 15, name: 'Mercedes-Benz' }
  ];

  await knex('brands').insert(brands);

  const cars = [
    { id: 1, user_id: 1, brand_id: 1, model: 'Toyota Corolla', year: 2018 },
    { id: 2, user_id: 1, brand_id: 2, model: 'Honda Civic', year: 2020 },
    { id: 3, user_id: 1, brand_id: 3, model: 'Ford Fiesta', year: 2015 },
    { id: 4, user_id: 1, brand_id: 4, model: 'Renault Kwid', year: 2021 },
    { id: 5, user_id: 1, brand_id: 5, model: 'Chevrolet Onix', year: 2022 },
    { id: 6, user_id: 2, brand_id: 6, model: 'Volkswagen Golf', year: 2019 },
    { id: 7, user_id: 2, brand_id: 7, model: 'Fiat Toro', year: 2022 },
    { id: 8, user_id: 2, brand_id: 8, model: 'Jeep Compass', year: 2021 },
    { id: 9, user_id: 2, brand_id: 9, model: 'Hyundai HB20', year: 2017 },
    { id: 10, user_id: 2, brand_id: 10, model: 'Nissan Kicks', year: 2019 },
    { id: 11, user_id: 3, brand_id: 11, model: 'Peugeot 208', year: 2020 },
    { id: 12, user_id: 3, brand_id: 12, model: 'Citroën C4 Cactus', year: 2021 },
    { id: 13, user_id: 3, brand_id: 5, model: 'Chevrolet Tracker', year: 2022 },
    { id: 14, user_id: 3, brand_id: 2, model: 'Honda Fit', year: 2016 },
    { id: 15, user_id: 3, brand_id: 3, model: 'Ford Ka', year: 2018 },
    { id: 16, user_id: 4, brand_id: 1, model: 'Toyota Yaris', year: 2021 },
    { id: 17, user_id: 4, brand_id: 6, model: 'Volkswagen Polo', year: 2019 },
    { id: 18, user_id: 4, brand_id: 13, model: 'Audi A3', year: 2020 },
    { id: 19, user_id: 4, brand_id: 14, model: 'BMW 320i', year: 2021 },
    { id: 20, user_id: 5, brand_id: 15, model: 'Mercedes-Benz C200', year: 2022 }
  ];

  await knex('cars').insert(cars);

  // Reset SQLite autoincrement sequences to keep IDs predictable across test runs
  if (knex.client.config.client === 'sqlite3') {
    await knex.raw("DELETE FROM sqlite_sequence WHERE name IN ('users', 'brands', 'cars')");
  } else if (knex.client.config.client === 'pg') {
    await knex.raw("SELECT setval('users_id_seq', (SELECT MAX(id) FROM users))");
    await knex.raw("SELECT setval('brands_id_seq', (SELECT MAX(id) FROM brands))");
    await knex.raw("SELECT setval('cars_id_seq', (SELECT MAX(id) FROM cars))");
  }
};
