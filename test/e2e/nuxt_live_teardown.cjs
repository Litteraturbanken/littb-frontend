const { removeStorageState } = require("./stage_session.cjs")

// Drops the stage session cookie the preflight wrote.
module.exports = async function nuxtLiveTeardown() {
    removeStorageState()
}
