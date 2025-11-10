import * as React from "react"

export interface SliderProps extends React.InputHTMLAttributes<HTMLInputElement> {
  onValueChange?: (value: number) => void;
}

const Slider = React.forwardRef<HTMLInputElement, SliderProps>(
  ({ className, onValueChange, ...props }, ref) => {
    return (
      <input
        type="range"
        className={`w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700 ${className}`}
        ref={ref}
        onChange={(e) => {
          onValueChange?.(Number(e.target.value));
        }}
        {...props}
      />
    )
  }
)
Slider.displayName = "Slider"

export { Slider }
