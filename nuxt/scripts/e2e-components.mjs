// E2E spec groups for one site component, so a worktree that changes only
// that component can run its own specs instead of the whole suite. Each entry
// is a Playwright file filter (matched against the spec path). Shared specs
// that exercise the component are listed under every component they cover.
// The full suite still runs before anything is deployed to Stage.
export const e2eComponents = {
  library: [
    "test/e2e/library",
    "test/e2e/shared-pagination",
    "test/e2e/search-responsive-comments"
  ],
  reader: [
    "test/e2e/reader",
    "test/e2e/editor-reader"
  ],
  "text-search": [
    "test/e2e/text-search",
    "test/e2e/shared-pagination",
    "test/e2e/search-responsive-comments"
  ]
}

export function e2eComponentFilters(names) {
  const filters = []
  for (const name of names) {
    const component = e2eComponents[name]
    if (!component) {
      const known = Object.keys(e2eComponents).join(", ")
      throw new Error(`Unknown E2E component "${name}". Known components: ${known}`)
    }
    for (const filter of component) {
      if (!filters.includes(filter)) filters.push(filter)
    }
  }
  return filters
}

export function splitComponentSelections(arguments_) {
  const components = []
  const passthrough = []
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index]
    if (argument.startsWith("--component=")) {
      components.push(...argument.slice("--component=".length).split(","))
    } else if (argument === "--component" && arguments_[index + 1]) {
      components.push(...arguments_[index + 1].split(","))
      index += 1
    } else {
      passthrough.push(argument)
    }
  }
  return { components: components.filter(Boolean), passthrough }
}
