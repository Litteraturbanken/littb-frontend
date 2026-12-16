import {
  isCanonicalPastedWorkId,
  libraryWorkIdFilterHref
} from "./library-navigation"
import {
  hasC0OrC1Control,
  hasEcmaWhitespace,
  hasLoneSurrogate
} from "#shared/utils/text-safety"

const pastedLbId = /(?<![\p{L}\p{N}_])lb[A-Za-z0-9_]+(?![\p{L}\p{N}_])/giu
const maximumPasteLength = 65_536
const maximumPastedIds = 100
const maximumSourceInfoUrnLength = 2000
const legacyEnvironmentShortcutKeys = new Set(["F19", "®", "ŗ"])
const legacyQuickSearchInfoKeys = new Set(["F20", "ı", "ī"])
const legacyAltShortcutKeys = new Set(["®", "ŗ", "ı", "ī"])
const productionHostname = "litteraturbanken.se"
const stagingHostname = "stage.litteraturbanken.se"

function editableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object" || !("closest" in target)) return false
  const element = target as Element
  return element.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null
}

function dialogTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object" || !("closest" in target)) return false
  return (target as Element).closest('dialog[open], [role="dialog"]') !== null
}

// A closed dialog shell may stay in the DOM, inert, while its leave transition
// runs. It is no longer open and must not swallow the shell shortcuts.
function openDialog(): boolean {
  return typeof document !== "undefined"
    && document.querySelector('dialog[open], [role="dialog"]:not([inert])') !== null
}

function hasFocusedPasteOwner(target: EventTarget | null): boolean {
  if (target === null) return false
  if (typeof target !== "object" || !("ownerDocument" in target)) return true
  const element = target as Element
  return element !== element.ownerDocument.body
    && element !== element.ownerDocument.documentElement
}

function modifiedProductionShortcut(event: KeyboardEvent): boolean {
  return event.defaultPrevented
    || event.isComposing
    || (event.altKey && !legacyAltShortcutKeys.has(event.key))
    || event.ctrlKey
    || event.metaKey
    || event.shiftKey
}

function productionShortcutTargetGuarded(
  eventTarget: EventTarget | null,
  activeElement: EventTarget | null
): boolean {
  return editableTarget(eventTarget)
    || editableTarget(activeElement)
    || dialogTarget(eventTarget)
    || dialogTarget(activeElement)
    || openDialog()
}

export function isProductionShortcutGuarded(
  event: KeyboardEvent,
  activeElement?: EventTarget | null
): boolean {
  const currentActiveElement = activeElement === undefined && typeof document !== "undefined"
    ? document.activeElement
    : activeElement ?? null
  return modifiedProductionShortcut(event)
    || productionShortcutTargetGuarded(event.target, currentActiveElement)
}

export function isPublicShellPasteGuarded(
  event: ClipboardEvent,
  activeElement?: EventTarget | null
): boolean {
  const currentActiveElement = activeElement === undefined && typeof document !== "undefined"
    ? document.activeElement
    : activeElement ?? null
  return event.defaultPrevented
    || hasFocusedPasteOwner(currentActiveElement)
    || editableTarget(event.target)
    || dialogTarget(event.target)
    || openDialog()
}

export function publicShellShortcutDestination(
  key: string,
  libraryHref: string
): string | null {
  if (key === "h") return "/historik"
  if (key === "b") return libraryHref
  return null
}

export function legacyQuickSearchInfoShortcut(key: string): boolean {
  return legacyQuickSearchInfoKeys.has(key)
}

export function legacyEnvironmentShortcutDestination(
  key: string,
  currentHref: string
): string | null {
  if (!legacyEnvironmentShortcutKeys.has(key)) return null
  try {
    const destination = new URL(currentHref)
    if (destination.protocol !== "http:" && destination.protocol !== "https:") return null
    destination.protocol = "https:"
    destination.hostname = destination.hostname.toLocaleLowerCase("en-US") === productionHostname
      ? stagingHostname
      : productionHostname
    destination.port = ""
    destination.username = ""
    destination.password = ""
    return destination.href
  } catch {
    return null
  }
}

export function pastedLbNavigationDestination(text: string): string | null {
  if (!text || text.length > maximumPasteLength) return null
  const matches = [...text.matchAll(pastedLbId)]
  if (matches.length === 0 || matches.length > maximumPastedIds) return null
  const ids = matches.map(match => {
    const value = match[0]!
    return `lb${value.slice(2)}`
  })
  if (ids.some(id => !isCanonicalPastedWorkId(id))) return null
  if (ids.length > 1) return libraryWorkIdFilterHref(ids)
  return `/editor/${encodeURIComponent(ids[0]!)}/ix/0/f`
}

function validUrn(urn: string, maximumLength: number): boolean {
  return Boolean(urn)
    && urn.length <= maximumLength
    && urn.trim() === urn
    && !hasEcmaWhitespace(urn)
    && !hasC0OrC1Control(urn)
    && !hasLoneSurrogate(urn)
}

export function encodedUrnResolverUrl(urn: string): string | null {
  if (!validUrn(urn, maximumSourceInfoUrnLength)) return null
  const queryValue = encodeURIComponent(urn).replaceAll("%3A", ":")
  return `https://urn.kb.se/resolve?urn=${queryValue}`
}

export function urnResolverUrl(urn: string | null): string | null {
  if (!urn || !validUrn(urn, 100)) return null
  return encodedUrnResolverUrl(urn)
}

export async function copyProductionValue(value: string): Promise<boolean> {
  if (!value || !navigator.clipboard?.writeText) return false
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    return false
  }
}
