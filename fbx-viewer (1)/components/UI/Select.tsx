import React, { useState, useRef, useEffect, useId, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { CheckIcon, ChevronDownIcon } from './Icons';

export interface SelectOption {
  label: string;
  value: string | number | boolean;
}

interface SelectProps {
  value: string | number | boolean;
  onChange: (value: any) => void;
  options: SelectOption[];
  /** Shown while nothing is chosen. It names the control only when nothing else does. */
  placeholder?: string;
  /** What the control is for, as a screen reader says it. */
  label?: string;
  /** The id of a visible label that names the control. */
  labelledBy?: string;
  /** For a <label htmlFor> beside the control. */
  id?: string;
  className?: string;
  disabled?: boolean;
}

/** Room kept between the list and the window's edge, and between the list and its control. */
const EDGE = 8;
const GAP = 4;
const LIST_MAX_HEIGHT = 240;

export const Select: React.FC<SelectProps> = ({
  value,
  onChange,
  options,
  placeholder,
  label,
  labelledBy,
  id,
  className = "",
  disabled = false
}) => {
  // The placeholder names the control only when nothing better does; a wrapping <label> otherwise can.
  const accessibleName = label ?? (labelledBy ? undefined : placeholder);
  const [isOpen, setIsOpen] = useState(false);
  const menuOpen = isOpen && !disabled;
  const selectId = useId().replaceAll(':', '');
  const listboxId = `select-${selectId}-listbox`;
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<React.CSSProperties>({ visibility: 'hidden' });
  const [activeIndex, setActiveIndex] = useState(-1);

  const optionId = (index: number) => `select-${selectId}-option-${index}`;
  const closeMenu = () => {
    setIsOpen(false);
    setActiveIndex(-1);
  };
  const openMenu = () => {
    if (disabled) return;
    const selectedIndex = options.findIndex((option) => option.value === value);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : (options.length > 0 ? 0 : -1));
    setIsOpen(true);
  };
  const selectOption = (option: SelectOption) => {
    if (disabled) return;
    onChange(option.value);
    closeMenu();
  };

  useEffect(() => {
    // A portal is outside the disabled trigger; close it when the control is locked.
    if (disabled) {
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (!isOpen) {
      setActiveIndex(-1);
      return;
    }
    const selectedIndex = options.findIndex((option) => option.value === value);
    setActiveIndex((current) => (
      current >= 0 && current < options.length
        ? current
        : selectedIndex >= 0 ? selectedIndex : (options.length > 0 ? 0 : -1)
    ));
  }, [disabled, isOpen, options, value]);

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) {
        openMenu();
        return;
      }
      if (options.length === 0) return;
      setActiveIndex((current) => {
        const start = current < 0 ? (event.key === 'ArrowDown' ? 0 : options.length - 1) : current;
        return event.key === 'ArrowDown'
          ? (start + 1) % options.length
          : (start - 1 + options.length) % options.length;
      });
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      if (!isOpen || options.length === 0) return;
      event.preventDefault();
      setActiveIndex(event.key === 'Home' ? 0 : options.length - 1);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!isOpen) {
        openMenu();
      } else if (activeIndex >= 0 && options[activeIndex]) {
        selectOption(options[activeIndex]);
      } else {
        closeMenu();
      }
      return;
    }
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      closeMenu();
    }
    // Tab moves on as usual and leaves nothing open behind it.
    if (event.key === 'Tab' && isOpen) closeMenu();
  };

  // The highlighted row stays in sight, from opening onwards.
  useEffect(() => {
    if (!menuOpen || activeIndex < 0) return;
    document.getElementById(optionId(activeIndex))?.scrollIntoView?.({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, menuOpen]);

  // Below the control when the list fits there, above when there is more room above; never past the
  // window's edges, and kept beside the control as anything around it scrolls or resizes.
  useLayoutEffect(() => {
    if (!menuOpen) return undefined;
    const place = () => {
      const trigger = containerRef.current?.getBoundingClientRect();
      if (!trigger) return;
      const wanted = Math.min(LIST_MAX_HEIGHT, dropdownRef.current?.scrollHeight ?? LIST_MAX_HEIGHT);
      const below = window.innerHeight - trigger.bottom - GAP - EDGE;
      const above = trigger.top - GAP - EDGE;
      const up = below < wanted && above > below;
      const width = Math.min(Math.max(trigger.width, 0), window.innerWidth - EDGE * 2);
      setPosition({
        position: 'fixed',
        width,
        left: Math.max(EDGE, Math.min(trigger.left, window.innerWidth - width - EDGE)),
        ...(up ? { bottom: window.innerHeight - trigger.top + GAP } : { top: trigger.bottom + GAP }),
        maxHeight: Math.max(0, Math.min(LIST_MAX_HEIGHT, up ? above : below)),
      });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [menuOpen, options.length]);

  // Handle click outside for both container and portal
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const isInsideContainer = containerRef.current && containerRef.current.contains(target);
      const isInsideDropdown = dropdownRef.current && dropdownRef.current.contains(target);

      if (!isInsideContainer && !isInsideDropdown) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
        document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const selectedOption = options.find(opt => opt.value === value);
  const displayLabel = selectedOption ? selectedOption.label : (placeholder ?? 'Select...');

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <button
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? listboxId : undefined}
        aria-activedescendant={menuOpen && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        aria-label={accessibleName}
        aria-labelledby={labelledBy}
        onClick={() => isOpen ? closeMenu() : openMenu()}
        onKeyDown={handleTriggerKeyDown}
        onBlur={(event) => {
          // Focus leaving for anywhere but the list closes it.
          if (!dropdownRef.current?.contains(event.relatedTarget as Node | null)) closeMenu();
        }}
        disabled={disabled}
        className={`flex h-6 w-full items-center justify-between rounded border bg-well px-2 text-left text-xs transition-colors duration-75 ${disabled ? 'cursor-not-allowed border-line opacity-50' : 'border-line hover:border-gray-700'} ${menuOpen ? 'border-accent/70' : ''}`}
      >
        <span className={`mr-2 truncate ${selectedOption ? 'text-ink' : 'text-ink-3'}`}>
          {displayLabel}
        </span>
        <ChevronDownIcon size={12} className="shrink-0 text-ink-3" />
      </button>

      {menuOpen && createPortal(
        <div
          ref={dropdownRef}
          id={listboxId}
          role="listbox"
          data-modal-portal=""
          aria-label={accessibleName}
          aria-labelledby={labelledBy}
          style={position}
          className="z-[9999] overflow-y-auto overflow-x-hidden rounded-lg border border-line bg-panel py-1 shadow-[0_12px_32px_rgb(0_0_0/0.55)]"
        >
          {options.length === 0 ? (
             <div className="px-3 py-1.5 text-center text-2xs text-ink-3">No options available</div>
          ) : (
             <div>
               {options.map((opt, idx) => {
                 const isSelected = opt.value === value;
                 return (
                  <button
                    key={`${String(opt.value)}-${idx}`}
                    id={optionId(idx)}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    tabIndex={-1}
                    onMouseEnter={() => setActiveIndex(idx)}
                    // Focus stays on the control while a row is picked.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectOption(opt)}
                    className={`flex h-6 w-full items-center justify-between px-2 text-left text-xs ${isSelected ? 'text-accent' : 'text-ink'} ${idx === activeIndex ? 'bg-white/5' : ''}`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isSelected && <CheckIcon size={12} />}
                  </button>
                 );
               })}
             </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
};
