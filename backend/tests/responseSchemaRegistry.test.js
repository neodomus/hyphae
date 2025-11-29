const { validateResponse } = require('../src/responseSchemaRegistry');

describe('responseSchemaRegistry', () => {
  test('valid data passes configured schema', () => {
    const data = [
      { id: 1, name: 'Alice', email: 'alice@example.com' },
      { id: 2, name: 'Bob', email: 'bob@example.com' }
    ];

    const result = validateResponse('users-list.schema.json', data);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  test('invalid data reports validation errors', () => {
    const invalidData = [{ name: 'Missing id' }];
    const result = validateResponse('users-list.schema.json', invalidData);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});
