"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  /** Muted text shown under the label, for options that need a word of explanation. */
  hint?: string;
}

interface MenuPosition {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  minWidth: number;
}

/**
 * A dropdown that looks and behaves the same in every browser.
 * The menu is rendered in a portal, so it is never clipped by a card, drawer or dialog.
 */
export function Select<T extends string = string>({
  value,
  onChange,
  options,
  ariaLabel,
  size = "md",
  align = "start",
  disabled = false,
  placeholder = "Choose",
  className,
  id,
}: {
  value: T | "";
  onChange: (value: T) => void;
  options: Array<SelectOption<T>>;
  ariaLabel?: string;
  size?: "sm" | "md";
  /** Which edge of the button the menu lines up with. */
  align?: "start" | "end";
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  id?: string;
}) {
  const listId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  const close = useCallback(() => {
    setOpen(false);
    setPosition(null);
  }, []);

  const openMenu = useCallback(() => {
    const button = buttonRef.current;
    if (!button || disabled) return;
    const rect = button.getBoundingClientRect();
    const estimatedHeight = Math.min(288, options.length * 40 + 10);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estimatedHeight + 12 && rect.top > spaceBelow;
    setPosition({
      left: align === "start" ? Math.max(8, rect.left) : undefined,
      right: align === "end" ? Math.max(8, window.innerWidth - rect.right) : undefined,
      top: openUp ? undefined : rect.bottom + 6,
      bottom: openUp ? window.innerHeight - rect.top + 6 : undefined,
      minWidth: rect.width,
    });
    setActive(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }, [align, disabled, options.length, selectedIndex]);

  // Close when the user clicks elsewhere, scrolls the page behind the menu, or resizes the window.
  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node && (menuRef.current?.contains(target) || buttonRef.current?.contains(target));
    const onPointerDown = (event: PointerEvent) => {
      if (!inside(event.target)) close();
    };
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node && menuRef.current?.contains(event.target))) close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, close]);

  // Keep the highlighted option in view when moving with the keyboard.
  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, listId]);

  function choose(index: number) {
    const option = options[index];
    if (!option) return;
    close();
    if (option.value !== value) onChange(option.value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;

    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActive((i) => Math.min(options.length - 1, i + 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        break;
      case "Home":
        event.preventDefault();
        setActive(0);
        break;
      case "End":
        event.preventDefault();
        setActive(options.length - 1);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        choose(active);
        break;
      case "Escape":
        // Close only the menu, not the drawer or dialog it may be sitting in.
        event.preventDefault();
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        close();
        break;
      case "Tab":
        close();
        break;
      default:
        break;
    }
  }

  return (
    <>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
        className={cn(
          "input flex cursor-pointer items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:bg-ink-25 disabled:text-ink-500",
          size === "sm" && "input-sm",
          open && "!border-ink-900 shadow-[0_0_0_4px_rgba(23,22,20,0.07)]",
          className
        )}
      >
        <span className={cn("truncate", !selected && "text-ink-400")}>{selected?.label ?? placeholder}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "shrink-0 text-ink-400 transition-transform duration-300 ease-out-expo",
            size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4",
            open && "rotate-180"
          )}
        />
      </button>

      {open &&
        position &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            // Keep keyboard focus on the button while the mouse is used in the menu.
            onMouseDown={(event) => event.preventDefault()}
            className="scroll-area animate-pop fixed z-[120] max-h-72 max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-ink-200 bg-white p-1 shadow-pop"
            style={{
              left: position.left,
              right: position.right,
              top: position.top,
              bottom: position.bottom,
              minWidth: Math.max(position.minWidth, 150),
              transformOrigin: position.bottom !== undefined ? "bottom" : "top",
            }}
          >
            {options.map((option, index) => {
              const isSelected = option.value === value;
              return (
                <div
                  key={option.value}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(index)}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-4 rounded-lg px-2.5 py-2 text-[13px] transition-colors duration-100",
                    index === active ? "bg-ink-100 text-ink-900" : "text-ink-700"
                  )}
                >
                  <span className="min-w-0">
                    <span className={cn("block truncate", isSelected && "font-medium text-ink-900")}>{option.label}</span>
                    {option.hint && <span className="block truncate text-xs text-ink-500">{option.hint}</span>}
                  </span>
                  <Check
                    aria-hidden="true"
                    strokeWidth={2.5}
                    className={cn("h-3.5 w-3.5 shrink-0 text-brand-600", isSelected ? "opacity-100" : "opacity-0")}
                  />
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
