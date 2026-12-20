export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    // Commit bodies carry pasted summaries and links that are not wrapped at 100 columns.
    "body-max-line-length": [0],
  },
};
