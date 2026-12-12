import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  // sk-ui-btn: identidade visual aprovada (vidro fosco) no projeto inteiro
  // — receita em index.css, só aparência, variantes/comportamento iguais.
  "sk-ui-btn inline-flex items-center justify-center gap-2 rounded-xl text-sm font-semibold ring-offset-background transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "sk-ui-btn--default bg-neon-mint/10 text-neon-mint border border-neon-mint/35 hover:bg-neon-mint/20 hover:border-neon-mint/60 hover:shadow-[0_0_14px] hover:shadow-neon-mint/25 active:scale-[0.97]",
        destructive:
          "sk-ui-btn--destructive bg-red-500/15 text-red-400 border border-red-500/40 hover:bg-red-500/25 hover:shadow-[0_0_14px] hover:shadow-red-500/25 active:scale-[0.97]",
        outline:
          "sk-ui-btn--outline bg-card text-neon-mint border border-neon-mint/35 hover:bg-neon-mint/10 hover:border-neon-mint/60 hover:shadow-[0_0_12px] hover:shadow-neon-mint/20 active:scale-[0.97]",
        secondary:
          "sk-ui-btn--secondary bg-violet-500/15 text-violet-300 border border-violet-500/35 hover:bg-violet-500/25 hover:shadow-[0_0_14px] hover:shadow-violet-500/25 active:scale-[0.97]",
        ghost:
          "sk-ui-btn--ghost text-neon-mint/70 hover:bg-neon-mint/10 hover:text-neon-mint active:scale-[0.97]",
        link:
          "sk-ui-btn--link text-neon-mint underline-offset-4 hover:underline hover:text-neon-mint/80",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-lg px-3 text-xs",
        lg: "h-11 px-8 text-base",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
