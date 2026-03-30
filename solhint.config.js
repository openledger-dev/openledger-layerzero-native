const base = require('@layerzerolabs/solhint-config');

module.exports = {
  ...base,
  rules: {
    ...base.rules,
    'max-line-length': ['warn', 140],
  },
};