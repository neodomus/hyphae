const { buildEndpointReport } = require('../scripts/cli/index');

describe('hyphae-cli buildEndpointReport', () => {
  it('summarises endpoints by type and verb', () => {
    const config = {
      endpoints: [
        {
          endpoint: 'users-list',
          verb: 'get',
          path: '/users',
          type: 'table',
          transaction: false,
          response_schema: 'users-list.schema.json'
        },
        {
          endpoint: 'users-create',
          verb: 'post',
          path: '/users',
          type: 'api',
          transaction: false
        }
      ]
    };

    const report = buildEndpointReport(config);

    expect(report.total).toBe(2);
    expect(report.byType.table).toBe(1);
    expect(report.byType.api).toBe(1);
    expect(report.byVerb.GET).toBe(1);
    expect(report.byVerb.POST).toBe(1);
    expect(report.endpoints).toHaveLength(2);
    expect(report.endpoints[0]).toMatchObject({
      endpoint: 'users-list',
      verb: 'GET',
      path: '/users',
      type: 'table',
      transaction: false,
      responseSchema: 'users-list.schema.json'
    });
  });

  it('handles missing endpoint fields gracefully', () => {
    const config = {
      endpoints: [
        {
          endpoint: 'health-check'
        }
      ]
    };

    const report = buildEndpointReport(config);

    expect(report.total).toBe(1);
    expect(report.byType.unknown).toBe(1);
    expect(report.byVerb.UNKNOWN).toBe(1);
    expect(report.endpoints[0]).toMatchObject({
      endpoint: 'health-check',
      verb: '',
      path: undefined,
      type: '',
      transaction: false,
      responseSchema: ''
    });
  });
});
