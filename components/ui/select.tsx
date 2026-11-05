"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"

import { cn } from "@/lib/utils"
import { ChevronDownIcon, CheckIcon, ChevronUpIcon, Loader2Icon, SearchIcon } from "lucide-react"

/**
 * One dropdown for the whole platform. The API is the shadcn/base-ui one every
 * page already writes; on top of it:
 *
 * - **Search.** A search box sits at the top of the popup whenever the items
 *   are rendered from a list (`.map` — they carry a `key`), whatever its length
 *   today: targets, sources and clusters grow, and a picker should not change
 *   shape when they do. A hand-written list gets one at `SEARCH_THRESHOLD`+
 *   items. `searchable` forces it on or off.
 *   Filtering is client-side over each item's text and value; pass
 *   `onSearchChange` to filter server-side instead (the items you render ARE
 *   the result — set `loading` while a request is in flight).
 * - **Long text.** The popup grows past the trigger up to a cap and wraps an
 *   item that is still too long, instead of clipping it; the trigger ellipsizes.
 */
const SEARCH_THRESHOLD = 8

/**
 * Open state, so the popup (which stays mounted after the first open) can reset
 * its search, and whether the items come from a list.
 */
const SelectRootContext = React.createContext({ open: false, listed: false })

/**
 * `{ value, label }` for every `SelectItem` written under this Select. Base UI
 * only learns labels from items once the popup has mounted, so without this a
 * closed `<SelectValue />` shows the raw value (an id, a slug) instead of
 * what the list says. Items rendered by a custom component are not reached and
 * keep that fallback; pass `items` (or `SelectValue` children) for those.
 */
type CollectedItem = { value: unknown; label: React.ReactNode; keyed: boolean }

function collectItems(node: React.ReactNode, out: CollectedItem[] = []) {
  React.Children.forEach(node, (child) => {
    if (!React.isValidElement<{ children?: React.ReactNode; value?: unknown; label?: string }>(child)) return
    if (child.type === SelectItem) {
      // A `key` is what a `.map` leaves behind; hand-written siblings have none.
      out.push({ value: child.props.value, label: child.props.children ?? child.props.label, keyed: child.key != null })
      return
    }
    if (child.props.children != null && typeof child.props.children !== "function") {
      collectItems(child.props.children, out)
    }
  })
  return out
}

function Select<Value, Multiple extends boolean | undefined = false>({
  onOpenChange,
  ...props
}: SelectPrimitive.Root.Props<Value, Multiple>) {
  const [openState, setOpenState] = React.useState(props.defaultOpen ?? false)
  const open = props.open ?? openState
  const collected = collectItems(props.children)
  const listed = collected.some((item) => item.keyed)
  const items = props.items ?? collected.map(({ value, label }) => ({ value, label }))
  return (
    <SelectRootContext.Provider value={{ open, listed }}>
      <SelectPrimitive.Root<Value, Multiple>
        {...props}
        items={items}
        onOpenChange={(next, details) => {
          setOpenState(next)
          onOpenChange?.(next, details)
        }}
      />
    </SelectRootContext.Provider>
  )
}

type SearchContextValue = {
  query: string
  /** null = the caller filters (server-side), every rendered item shows. */
  match: ((text: string, query: string) => boolean) | null
  register: (id: string) => () => void
  report: (id: string, visible: boolean) => void
}

const SearchContext = React.createContext<SearchContextValue | null>(null)

function defaultMatch(text: string, query: string) {
  const haystack = text.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word))
}

/** Plain text of a React node — what an item is searched by. */
function textOf(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(" ")
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children)
  return ""
}

function SelectGroup({ className, ...props }: SelectPrimitive.Group.Props) {
  return (
    <SelectPrimitive.Group
      data-slot="select-group"
      // A group whose every item a search filtered out hides with its label.
      className={cn("scroll-my-1 p-1 [&:not(:has([role=option]:not([data-filtered])))]:hidden", className)}
      {...props}
    />
  )
}

function SelectValue({ className, ...props }: SelectPrimitive.Value.Props) {
  return (
    <SelectPrimitive.Value
      data-slot="select-value"
      // One line, ellipsized: whatever an item renders (icons, a hint span, a
      // wrapping div) is laid out inline here.
      className={cn(
        "block min-w-0 flex-1 truncate text-left [&_div]:inline [&_p]:inline [&_svg]:mr-1.5 [&_svg]:inline-block [&_svg]:align-[-0.125em]",
        className
      )}
      {...props}
    />
  )
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ...props
}: SelectPrimitive.Trigger.Props & {
  size?: "sm" | "default"
}) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "flex w-fit max-w-full min-w-0 items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-placeholder:text-muted-foreground data-[size=default]:h-8 data-[size=sm]:h-7 data-[size=sm]:rounded-[min(var(--radius-md),10px)] dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon
        render={
          <ChevronDownIcon className="pointer-events-none size-4 text-muted-foreground" />
        }
      />
    </SelectPrimitive.Trigger>
  )
}

const OPTION_SELECTOR = '[role="option"]:not([data-disabled]):not([data-filtered])'

function SelectContent({
  className,
  children,
  side = "bottom",
  sideOffset = 4,
  align = "start",
  alignOffset = 0,
  alignItemWithTrigger = false,
  searchable,
  searchPlaceholder = "Search…",
  onSearchChange,
  filter,
  loading = false,
  emptyText = "No matches",
  ...props
}: SelectPrimitive.Popup.Props &
  Pick<
    SelectPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "alignItemWithTrigger"
  > & {
    /** Show the search box. Default: items rendered from a list, `SEARCH_THRESHOLD`+ items, or `onSearchChange` set. */
    searchable?: boolean
    searchPlaceholder?: string
    /** Server-side search: called as the query changes (and with "" on close). Turns client filtering off unless `filter` is given. */
    onSearchChange?: (query: string) => void
    /** Client-side matcher, or `false` to show every rendered item. */
    filter?: false | ((text: string, query: string) => boolean)
    /** A server-side search is in flight. */
    loading?: boolean
    emptyText?: React.ReactNode
  }) {
  const { open, listed } = React.useContext(SelectRootContext)
  const [query, setQuery] = React.useState("")
  const [total, setTotal] = React.useState(0)
  const [visible, setVisible] = React.useState(0)
  const ids = React.useRef(new Set<string>())
  const shown = React.useRef(new Set<string>())
  const inputRef = React.useRef<HTMLInputElement>(null)
  const popupRef = React.useRef<HTMLDivElement>(null)
  const onSearchChangeRef = React.useRef(onSearchChange)
  React.useEffect(() => {
    onSearchChangeRef.current = onSearchChange
  })

  const showSearch =
    searchable ?? (onSearchChange != null || (listed && total > 0) || total >= SEARCH_THRESHOLD)
  const searching = showSearch && query.trim() !== ""
  const match =
    filter === false ? null : filter ?? (onSearchChange ? null : defaultMatch)

  const queryRef = React.useRef(query)
  const changeQuery = React.useCallback((next: string) => {
    queryRef.current = next
    setQuery(next)
    onSearchChangeRef.current?.(next)
  }, [])

  // The popup stays mounted after the first open, so the query is reset on
  // close rather than by unmounting.
  React.useLayoutEffect(() => {
    if (!open) {
      if (queryRef.current !== "") changeQuery("")
      return
    }
    if (!showSearch) return
    // Base UI moves focus to the selected item as it opens; take it after.
    const timer = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0)
    return () => window.clearTimeout(timer)
  }, [open, showSearch, changeQuery])

  const ctx = React.useMemo<SearchContextValue>(
    () => ({
      query: showSearch ? query : "",
      match,
      register: (id) => {
        ids.current.add(id)
        setTotal(ids.current.size)
        return () => {
          ids.current.delete(id)
          shown.current.delete(id)
          setTotal(ids.current.size)
          setVisible(shown.current.size)
        }
      },
      report: (id, isVisible) => {
        if (isVisible) shown.current.add(id)
        else shown.current.delete(id)
        setVisible(shown.current.size)
      },
    }),
    [query, match, showSearch]
  )

  function options() {
    return Array.from(popupRef.current?.querySelectorAll<HTMLElement>(OPTION_SELECTOR) ?? [])
  }
  function firstOption() {
    return options()[0] ?? null
  }

  function onSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape" || event.key === "Tab") return
    // Everything else stays in the input — the popup's typeahead must not see it.
    event.stopPropagation()
    if (event.key === "ArrowDown") {
      event.preventDefault()
      firstOption()?.focus()
    } else if (event.key === "Enter") {
      event.preventDefault()
      const option = firstOption()
      if (!option) return
      // An item only commits while highlighted, and focusing it is what highlights it.
      option.focus()
      requestAnimationFrame(() => option.click())
    }
  }

  // Typing while an item has focus goes to the search box instead of jumping
  // by first letter. While a search hides items, arrow keys walk the visible
  // ones here — the list's own navigation would land on hidden items.
  function onPopupKeyDownCapture(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!showSearch || event.target === inputRef.current) return
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      const list = options()
      const at = list.indexOf(event.target as HTMLElement)
      if (at === -1) return
      if (!searching && !(event.key === "ArrowUp" && at === 0)) return
      event.preventDefault()
      event.stopPropagation()
      if (event.key === "ArrowUp" && at === 0) inputRef.current?.focus()
      else if (event.key === "ArrowDown") list[Math.min(at + 1, list.length - 1)]?.focus()
      else if (event.key === "ArrowUp") list[at - 1]?.focus()
      else if (event.key === "Home") list[0]?.focus()
      else list[list.length - 1]?.focus()
      return
    }
    if (event.key.length === 1 && event.key !== " " && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.stopPropagation()
      inputRef.current?.focus()
    } else if (event.key === "Backspace") {
      event.stopPropagation()
      inputRef.current?.focus()
    }
  }

  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        alignItemWithTrigger={alignItemWithTrigger && !showSearch}
        className="isolate z-50"
      >
        <SelectPrimitive.Popup
          ref={popupRef}
          data-slot="select-content"
          data-align-trigger={alignItemWithTrigger && !showSearch}
          onKeyDownCapture={onPopupKeyDownCapture}
          className={cn(
            "relative isolate z-50 max-h-[min(var(--available-height),24rem)] w-max max-w-[min(32rem,calc(100vw-1rem))] min-w-(--anchor-width) origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-[align-trigger=true]:animate-none data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            "[&:not(:has([data-slot=select-search]))]:min-w-36",
            className
          )}
          {...props}
        >
          {showSearch && (
            <div
              data-slot="select-search"
              className="sticky top-0 z-20 flex min-w-56 items-center gap-1.5 border-b border-border bg-popover px-2.5"
            >
              <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => changeQuery(event.target.value)}
                onKeyDown={onSearchKeyDown}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                autoComplete="off"
                spellCheck={false}
                className="h-8 w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
              {loading && <Loader2Icon className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
            </div>
          )}
          <SelectScrollUpButton />
          <SearchContext.Provider value={ctx}>
            <SelectPrimitive.List>{children}</SelectPrimitive.List>
          </SearchContext.Provider>
          {(searching || loading) && visible === 0 && (
            <div className="px-2.5 py-3 text-center text-xs text-muted-foreground">
              {loading ? "Searching…" : emptyText}
            </div>
          )}
          <SelectScrollDownButton />
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({
  className,
  ...props
}: SelectPrimitive.GroupLabel.Props) {
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={cn("px-1.5 py-1 text-xs text-muted-foreground", className)}
      {...props}
    />
  )
}

function SelectItem({
  className,
  children,
  ...props
}: SelectPrimitive.Item.Props) {
  const search = React.useContext(SearchContext)
  const id = React.useId()
  const { register, report } = search ?? {}
  const text = `${props.label ?? textOf(children)} ${typeof props.value === "string" ? props.value : ""}`
  const isVisible =
    !search || !search.match || search.query.trim() === "" || search.match(text, search.query.trim())

  React.useLayoutEffect(() => register?.(id), [register, id])
  React.useLayoutEffect(() => report?.(id, isVisible), [report, id, isVisible])

  // Filtered out = hidden, never unmounted: Base UI clears the value when the
  // selected item leaves the list.
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      data-filtered={isVisible ? undefined : ""}
      aria-hidden={isVisible ? undefined : true}
      className={cn(
        "relative flex w-full cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
        className,
        !isVisible && "hidden"
      )}
      {...props}
    >
      <SelectPrimitive.ItemText className="flex min-w-0 flex-1 gap-2 break-words whitespace-normal">
        {children}
      </SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator
        render={
          <span className="pointer-events-none absolute top-1/2 right-2 flex size-4 -translate-y-1/2 items-center justify-center" />
        }
      >
        <CheckIcon className="pointer-events-none" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({
  className,
  ...props
}: SelectPrimitive.Separator.Props) {
  const search = React.useContext(SearchContext)
  // A separator between groups means nothing while a search hides most of them.
  if (search?.query.trim()) return null
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("pointer-events-none -mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  )
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpArrow>) {
  return (
    <SelectPrimitive.ScrollUpArrow
      data-slot="select-scroll-up-button"
      className={cn(
        "top-0 z-10 flex w-full cursor-default items-center justify-center bg-popover py-1 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      <ChevronUpIcon
      />
    </SelectPrimitive.ScrollUpArrow>
  )
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownArrow>) {
  return (
    <SelectPrimitive.ScrollDownArrow
      data-slot="select-scroll-down-button"
      className={cn(
        "bottom-0 z-10 flex w-full cursor-default items-center justify-center bg-popover py-1 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      <ChevronDownIcon
      />
    </SelectPrimitive.ScrollDownArrow>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
