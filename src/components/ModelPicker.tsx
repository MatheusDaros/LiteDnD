"use client";

import { Check, ChevronDown, Plus, type LucideIcon } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { ModelOption } from "@/lib/types";

function Recommended() {
  return <span className="shrink-0 rounded-full border border-amber-500/30 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-3 text-amber-300">Recommended</span>;
}

type Props = {
  label: string;
  subtitle: string;
  icon: LucideIcon;
  options: readonly ModelOption[];
  value: string;
  onChange: (id: string) => void;
};

export function ModelPicker({ label, subtitle, icon: Icon, options, value, onChange }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const customInput = useRef<HTMLInputElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState(0);
  const [custom, setCustom] = useState(false);
  const [customId, setCustomId] = useState("");

  const selectedIndex = options.findIndex((option) => option.id === value);
  const selected = options[selectedIndex];
  const open = host !== null;
  const listId = id + "-options";

  function openPicker() {
    const button = trigger.current;
    if (!button) return;
    setActive(selectedIndex === -1 ? options.length : selectedIndex);
    setCustom(false);
    setHost(button.closest("dialog") ?? document.body);
  }

  function closePicker(restoreFocus = false) {
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
    setHost(null);
  }

  function choose(index: number) {
    if (index === options.length) {
      setCustomId(selected ? "" : value);
      setCustom(true);
      return;
    }
    const option = options[index];
    if (option) {
      onChange(option.id);
      closePicker(true);
    }
  }

  function applyCustom() {
    const trimmed = customId.trim();
    if (!trimmed) return;
    onChange(trimmed);
    closePicker(true);
  }

  useLayoutEffect(() => {
    const button = trigger.current;
    const menu = panel.current;
    if (!host || !button || !menu) return;

    function place() {
      if (!button || !menu || !host) return;
      const anchor = button.getBoundingClientRect();
      const boundary = host === document.body ? undefined : host.getBoundingClientRect();
      const scroller = button.closest("[data-settings-scroll]")?.getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportRight = viewportLeft + (viewport?.width ?? window.innerWidth);
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
      if (scroller && (anchor.bottom <= scroller.top || anchor.top >= scroller.bottom)) {
        setHost(null);
        return;
      }

      const gutter = 12;
      const gap = 8;
      const leftEdge = Math.max(viewportLeft, boundary?.left ?? viewportLeft) + gutter;
      const rightEdge = Math.min(viewportRight, boundary?.right ?? viewportRight) - gutter;
      const width = Math.min(Math.max(anchor.width, 360), rightEdge - leftEdge);
      const left = Math.max(leftEdge, Math.min(anchor.left, rightEdge - width));
      const topEdge = Math.max(viewportTop + gutter, scroller?.top ?? viewportTop);
      const bottomEdge = Math.min(viewportBottom - gutter, scroller?.bottom ?? viewportBottom);
      const below = bottomEdge - anchor.bottom - gap;
      const above = anchor.top - topEdge - gap;
      const opensUp = below < 352 && above > below;
      const room = Math.max(opensUp ? above : below, 0);
      Object.assign(menu.style, {
        width: width + "px",
        left: left + "px",
        maxHeight: Math.min(416, room) + "px",
        top: opensUp ? "auto" : anchor.bottom + gap + "px",
        bottom: opensUp ? window.innerHeight - anchor.top + gap + "px" : "auto",
      });
    }

    function handleScroll(event: Event) {
      if (!(event.target instanceof Node) || !menu?.contains(event.target)) place();
    }

    place();
    list.current?.focus({ preventScroll: true });
    const viewport = window.visualViewport;
    document.addEventListener("scroll", handleScroll, { capture: true, passive: true });
    window.addEventListener("resize", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      document.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [host]);

  useEffect(() => {
    if (!host) return;
    function dismiss(event: Event) {
      const target = event.target;
      if (target instanceof Node && !trigger.current?.contains(target) && !panel.current?.contains(target)) {
        setHost(null);
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [host]);

  useLayoutEffect(() => {
    if (open && custom) customInput.current?.focus({ preventScroll: true });
  }, [open, custom]);

  useLayoutEffect(() => {
    const body = list.current;
    const current = document.getElementById(listId + "-" + active);
    if (!open || !body || !current) return;
    const bodyRect = body.getBoundingClientRect();
    const rowRect = current.getBoundingClientRect();
    if (rowRect.top < bodyRect.top) body.scrollTop += rowRect.top - bodyRect.top;
    if (rowRect.bottom > bodyRect.bottom) body.scrollTop += rowRect.bottom - bodyRect.bottom;
  }, [open, active, listId]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp":
        event.preventDefault();
        setActive((current) => (current + (event.key === "ArrowDown" ? 1 : options.length)) % (options.length + 1));
        break;
      case "Home":
      case "End":
        event.preventDefault();
        setActive(event.key === "Home" ? 0 : options.length);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        choose(active);
        break;
    }
  }

  return (
    <>
      <button ref={trigger} type="button" aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? listId : undefined} aria-labelledby={id + "-role " + id + "-selection"}
        onClick={() => open ? closePicker() : openPicker()}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) openPicker();
          }
        }}
        className={`grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-xl border bg-zinc-900/90 px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 sm:grid-cols-[auto_minmax(max-content,1fr)_minmax(0,2fr)_auto] ${open ? "border-amber-500/45" : "border-zinc-800 hover:border-zinc-700"}`}>
        <span className="grid size-8 place-items-center rounded-lg border border-amber-400/10 bg-amber-400/[0.07] text-amber-200/85">
          <Icon size={17} strokeWidth={1.7} aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span id={id + "-role"} className="block text-sm font-semibold leading-tight text-zinc-100">{label}</span>
          <span className="mt-0.5 block text-xs leading-tight text-zinc-400">{subtitle}</span>
        </span>
        <span className="col-start-2 row-start-2 grid min-w-0 gap-1 sm:col-start-3 sm:row-start-1 sm:justify-items-end sm:text-right">
          <span id={id + "-selection"} className="text-sm font-semibold leading-tight text-zinc-100">{selected?.label ?? "Custom model"}</span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 sm:justify-end">
            <span title={value} className="min-w-0 max-w-full truncate font-mono text-[11px] leading-tight text-zinc-400">{value}</span>
            {selected?.recommended && <Recommended />}
          </span>
        </span>
        <span className={`col-start-3 row-start-1 text-zinc-400 transition-transform motion-reduce:transition-none sm:col-start-4 ${open ? "rotate-180 text-amber-300" : ""}`}>
          <ChevronDown size={14} aria-hidden="true" />
        </span>
      </button>

      {host && createPortal(
        <div ref={panel} className="fixed z-50 flex flex-col overflow-hidden rounded-xl border border-zinc-700/80 bg-zinc-950/95 p-1.5 shadow-2xl shadow-black/70 backdrop-blur-md"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              closePicker(true);
            } else if (event.key === "Tab" && !custom) {
              closePicker(true);
            }
          }}>
          <div className="shrink-0 px-2.5 pb-1.5 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.17em] text-zinc-400">{label} models</div>
          <div ref={list} id={listId} role="listbox" aria-label={label + " models"} aria-activedescendant={listId + "-" + active}
            tabIndex={0} onKeyDown={navigate} className="min-h-0 overflow-auto overscroll-contain rounded-lg outline-none focus-visible:outline-none">
            {options.map((option, index) => (
              <div key={option.id} role="option" id={listId + "-" + index} aria-selected={index === selectedIndex}
                onPointerMove={(event) => { if (event.pointerType === "mouse") setActive(index); }}
                onClick={() => choose(index)}
                className={`cursor-pointer rounded-lg border px-2.5 py-2 ${active === index ? "border-amber-300/15 bg-amber-400/10" : "border-transparent"}`}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-medium leading-snug text-zinc-100">{option.label}</span>
                  {option.recommended && <Recommended />}
                  {index === selectedIndex && <Check size={15} className="ml-auto shrink-0 text-amber-300" aria-hidden="true" />}
                </div>
                <p className="break-all font-mono text-xs text-zinc-400">{option.id}</p>
                {option.note && <p className="mt-0.5 text-xs leading-snug text-zinc-400">{option.note}</p>}
              </div>
            ))}
            <div role="option" id={listId + "-" + options.length} aria-selected={!selected}
              onClick={() => choose(options.length)}
              onPointerMove={(event) => { if (event.pointerType === "mouse") setActive(options.length); }}
              className={`mt-1 flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-sm text-zinc-200 ${active === options.length ? "border-amber-300/15 bg-amber-400/10" : "border-transparent"}`}>
              <Plus size={15} className="text-amber-300" aria-hidden="true" />
              Custom model ID…
              {!selected && <Check size={15} className="ml-auto text-amber-300" aria-hidden="true" />}
            </div>
          </div>
          {custom && <div className="mt-1.5 flex shrink-0 gap-2 border-t border-zinc-800 px-1 pt-2">
            <input ref={customInput} aria-label={`Custom model ID for ${label}`} className="field min-w-0 flex-1 font-mono text-xs"
              placeholder="model-id" value={customId} onChange={(event) => setCustomId(event.target.value)} spellCheck={false}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  applyCustom();
                }
              }} />
            <button type="button" className="button button-primary" disabled={!customId.trim()} onClick={applyCustom}>Apply</button>
          </div>}
        </div>,
        host,
      )}
    </>
  );
}
