// A new value on every build, added to CSS/JS links (?v=…) so browsers fetch the fresh files
// after each deploy instead of reusing yesterday's cached copy.
export default { v: Date.now().toString(36) };
