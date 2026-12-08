import { useState, useRef, useEffect } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectSharkOption {
  value: string;
  label: string;
}

interface SelectSharkProps {
  options: SelectSharkOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

export function SelectShark({
  options,
  value,
  onChange,
  placeholder = "Selecione...",
  className,
  disabled,
}: SelectSharkProps) {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((o) => o.value === value);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSelect = (optValue: string) => {
    onChange(optValue);
    setIsOpen(false);
  };

  return (
    <div ref={ref} className={cn("relative select-shark-root", className)}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setIsOpen((v) => !v)}
        className={cn(
          "select-shark-trigger",
          "w-full flex items-center justify-between gap-2 px-4 py-3 rounded-xl",
          "text-sm font-medium text-left outline-none",
          "transition-all duration-200",
          isOpen
            ? "border border-neon-mint shadow-[0_0_14px] shadow-neon-mint/25 bg-popover"
            : "border border-border bg-popover/90 hover:border-neon-mint/50 hover:shadow-[0_0_8px] shadow-neon-mint/10",
          disabled && "opacity-50 cursor-not-allowed"
        )}
      >
        <span className={selectedOption ? "text-foreground" : "text-muted-foreground"}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            "w-4 h-4 text-neon-mint/70 shrink-0 transition-transform duration-200",
            isOpen && "rotate-180"
          )}
        />
      </button>

      <div
        className={cn(
          "select-shark-dropdown",
          "absolute z-[999] left-0 right-0 top-[calc(100%+6px)]",
          "rounded-xl overflow-hidden",
          "transition-all duration-200 origin-top",
          isOpen
            ? "opacity-100 scale-y-100 translate-y-0 pointer-events-auto border border-neon-mint/30 shadow-[0_8px_32px_rgba(0,0,0,0.6),0_0_20px] shadow-neon-mint/10"
            : "opacity-0 scale-y-95 -translate-y-1 pointer-events-none border border-transparent"
        )}
        style={{
          background: "rgba(10,10,30,0.97)",
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
        }}
      >
        <div className="select-shark-list max-h-[220px] overflow-y-auto py-1">
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleSelect(opt.value)}
                className={cn(
                  "w-full flex items-center justify-between px-4 py-2.5 text-sm text-left",
                  "transition-colors duration-150",
                  isSelected
                    ? "bg-neon-mint/10 text-neon-mint font-semibold"
                    : "text-foreground/75 hover:bg-foreground/[0.07] hover:text-foreground"
                )}
              >
                <span>{opt.label}</span>
                {isSelected && (
                  <span className="w-1.5 h-1.5 rounded-full bg-neon-mint shadow-[0_0_8px] shadow-neon-mint shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
