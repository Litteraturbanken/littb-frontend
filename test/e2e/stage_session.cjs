// Authelia login for the live suite against stage.litteraturbanken.se.
//
// The edge sends anonymous page requests to auth.litteraturbanken.se, so the
// suite logs in once as the codex-stage automation account (lb-infra group
// svenska-stage-agents, granted in jobs/authelia.nomad) and hands Playwright
// only the resulting session cookie. The password is read from lb-infra's
// SOPS file, never printed, and never enters the browser. Other origins (a
// local Nuxt server) need no login.
const { execFileSync } = require("node:child_process")
const { chmodSync, mkdirSync, rmSync, writeFileSync } = require("node:fs")
const { homedir, tmpdir, userInfo } = require("node:os")
const { dirname, join } = require("node:path")

const STAGE_ORIGIN = "https://stage.litteraturbanken.se"
const AUTH_ORIGIN = "https://auth.litteraturbanken.se"
const USERNAME = "codex-stage"
const SECRET_KEY = '["svenska_stage_agent_password"]'
const COOKIE_NAME = "authelia_session"

const storageStatePath = join(
    tmpdir(),
    `littb-stage-auth-${userInfo().uid}`,
    "storage-state.json"
)

function requiresStageLogin(origin) {
    return origin.replace(/\/$/, "") === STAGE_ORIGIN
}

function secretsFile() {
    if (process.env.LITTB_STAGE_SECRETS) return process.env.LITTB_STAGE_SECRETS
    const infra = process.env.LB_INFRA_REPOSITORY || join(homedir(), "dev/lb-infra")
    return join(infra, "secrets/nomad.sops.yaml")
}

function loadPassword() {
    const source = secretsFile()
    let password
    try {
        password = execFileSync("sops", ["--decrypt", "--extract", SECRET_KEY, source], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
            timeout: 30000
        }).trim()
    } catch {
        throw new Error(
            `Stage login: cannot decrypt ${SECRET_KEY} from ${source} ` +
            "(set LITTB_STAGE_SECRETS or LB_INFRA_REPOSITORY, and check SOPS access)"
        )
    }
    if (password.length < 32 || /\s/.test(password)) {
        throw new Error(`Stage login: ${SECRET_KEY} in ${source} is malformed`)
    }
    return password
}

// Returns the Authelia session cookie as a Playwright cookie object.
async function loginToStage() {
    let response
    try {
        response = await fetch(`${AUTH_ORIGIN}/api/firstfactor`, {
            method: "POST",
            redirect: "manual",
            signal: AbortSignal.timeout(15000),
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                username: USERNAME,
                password: loadPassword(),
                keepMeLoggedIn: false,
                targetURL: `${STAGE_ORIGIN}/`
            })
        })
    } catch (error) {
        if (error.message.startsWith("Stage login:")) throw error
        throw new Error(`Stage login failed: ${AUTH_ORIGIN} (${error.message})`)
    }
    if (response.status !== 200) {
        throw new Error(
            `Stage login failed: ${AUTH_ORIGIN} answered HTTP ${response.status} for ${USERNAME}`
        )
    }
    const setCookie = response.headers.getSetCookie()
        .find(header => header.startsWith(`${COOKIE_NAME}=`))
    if (!setCookie) {
        throw new Error(`Stage login failed: ${AUTH_ORIGIN} set no ${COOKIE_NAME} cookie`)
    }
    const value = setCookie.slice(COOKIE_NAME.length + 1).split(";")[0]
    return {
        name: COOKIE_NAME,
        value,
        domain: ".litteraturbanken.se",
        path: "/",
        expires: -1,
        httpOnly: true,
        secure: true,
        sameSite: "Lax"
    }
}

function writeStorageState(cookie) {
    mkdirSync(dirname(storageStatePath), { recursive: true, mode: 0o700 })
    chmodSync(dirname(storageStatePath), 0o700)
    writeFileSync(storageStatePath, JSON.stringify({ cookies: [cookie], origins: [] }), {
        mode: 0o600
    })
}

function removeStorageState() {
    rmSync(dirname(storageStatePath), { recursive: true, force: true })
}

module.exports = {
    STAGE_ORIGIN,
    loginToStage,
    removeStorageState,
    requiresStageLogin,
    storageStatePath,
    writeStorageState
}
