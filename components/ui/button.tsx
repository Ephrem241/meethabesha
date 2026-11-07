import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium tracking-[0.01em] transition-all duration-200 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-gradient-to-b from-rose-hover to-rose text-ivory shadow-glow ring-1 ring-inset ring-white/10 hover:brightness-110 hover:shadow-[0_14px_36px_-12px_rgb(200_45_105/0.75)]",
        gold: "bg-gradient-to-b from-gold-soft to-gold text-midnight shadow-[0_10px_30px_-14px_rgb(232_183_106/0.7)] hover:brightness-105",
        secondary: "bg-ivory/[0.07] text-ivory ring-1 ring-inset ring-ivory/12 hover:bg-ivory/12 hover:ring-ivory/20",
        outline: "text-ivory ring-1 ring-inset ring-gold/40 hover:bg-gold/10 hover:ring-gold/60",
        ghost: "text-ivory/80 hover:bg-ivory/8 hover:text-ivory",
        danger: "bg-error/15 text-error ring-1 ring-inset ring-error/30 hover:bg-error/25",
        link: "text-gold underline-offset-4 hover:underline px-0 h-auto",
      },
      size: {
        sm: "h-9 px-4 pointer-coarse:h-11",
        md: "h-11 px-5",
        lg: "h-12 px-7 text-[15px]",
        icon: "size-10",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, loading, children, disabled, ...props }, ref) => {
    if (asChild) {
      return <Slot ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props}>{children}</Slot>;
    }
    return (
      <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...props}>
        {loading && <Loader2 className="animate-spin" aria-hidden />}
        {children}
      </button>
    );
  },
);
Button.displayName = "Button";
