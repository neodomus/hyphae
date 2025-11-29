function resolveTemplate(template, payload) {
  if (template === undefined || template === null) {
    return undefined;
  }

  if (typeof template !== 'string') {
    return template;
  }

  const directMatch = template.match(/^\{([^}]+)\}$/);
  if (directMatch) {
    const key = directMatch[1];
    if (Object.prototype.hasOwnProperty.call(payload, key)) {
      return payload[key];
    }
    return undefined;
  }

  let missingValue = false;
  const result = template.replace(/\{([^}]+)\}/g, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(payload, key)) {
      return payload[key];
    }
    missingValue = true;
    return '';
  });

  return missingValue ? undefined : result;
}

module.exports = {
  resolveTemplate
};
