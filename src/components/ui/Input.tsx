// src/components/ui/Input.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Form fields
 * Input, Select, Textarea, Checkbox, Slider, NumberInput with stable IDs,
 * proper aria attributes, and consistent error/hint handling.
 * ============================================================================
 */

import React, {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { cn } from '@/lib/utils'
import { tokens } from '@/lib/tokens'

// ─────────────────────────────────────────────────────────────
// Field ID helper (stable — uses useId under the hood)
// ─────────────────────────────────────────────────────────────

function useFieldId(provided?: string, label?: string): string {
  const generated = useId()
  if (provided) return provided
  if (label) {
    return label.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + generated
  }
  return `field-${generated}`
}

// ─────────────────────────────────────────────────────────────
// Shared field props + sub-components
// ─────────────────────────────────────────────────────────────

interface BaseFieldProps {
  label?: string
  error?: string
  hint?: string
  required?: boolean
}

interface FieldLabelProps {
  htmlFor: string
  required?: boolean
  children: React.ReactNode
}

function FieldLabel({ htmlFor, required, children }: FieldLabelProps) {
  return (
    <label
      htmlFor={htmlFor}
      className="font-mono text-[0.6rem] font-bold uppercase tracking-wider"
      style={{ color: tokens.textDim }}
    >
      {children}
      {required && (
        <>
          <span aria-hidden="true" className="ml-1" style={{ color: tokens.red }}>
            *
          </span>
          <span className="sr-only">(required)</span>
        </>
      )}
    </label>
  )
}

interface FieldErrorProps {
  id: string
  children: string
}

function FieldError({ id, children }: FieldErrorProps) {
  return (
    <span
      id={id}
      role="alert"
      className="font-mono text-[0.6rem] font-bold"
      style={{ color: tokens.red }}
    >
      {children}
    </span>
  )
}

interface FieldHintProps {
  id: string
  children: string
}

function FieldHint({ id, children }: FieldHintProps) {
  return (
    <span
      id={id}
      className="font-mono text-[0.6rem] opacity-60"
      style={{ color: tokens.textDim }}
    >
      {children}
    </span>
  )
}

// ─────────────────────────────────────────────────────────────
// Input
// ─────────────────────────────────────────────────────────────

export interface InputProps
  extends InputHTMLAttributes<HTMLInputElement>,
    BaseFieldProps {}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  function Input(
    { label, error, hint, required, className, id, type = 'text', ...props },
    ref,
  ) {
    const fieldId = useFieldId(id, label)
    const errorId = error ? `${fieldId}-error` : undefined
    const hintId = hint && !error ? `${fieldId}-hint` : undefined
    const describedBy = errorId ?? hintId

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <FieldLabel htmlFor={fieldId} required={required}>
            {label}
          </FieldLabel>
        )}
        <input
          ref={ref}
          id={fieldId}
          type={type}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          required={required}
          className={cn(
            'w-full rounded-lg border px-3 py-2.5 font-mono text-xs transition-all',
            'focus:outline-none focus:ring-2',
            error
              ? 'border-red/50 focus:border-red focus:ring-red/10'
              : 'border-border focus:border-cyan/40 focus:ring-cyan/10',
            props.disabled && 'cursor-not-allowed opacity-50',
            className,
          )}
          style={{
            backgroundColor: tokens.bg,
            color: tokens.text,
            borderColor: error ? tokens.red : tokens.border,
          }}
          {...props}
        />
        {error && <FieldError id={errorId!}>{error}</FieldError>}
        {hint && !error && <FieldHint id={hintId!}>{hint}</FieldHint>}
      </div>
    )
  },
)
Input.displayName = 'Input'

// ─────────────────────────────────────────────────────────────
// NumberInput
// ─────────────────────────────────────────────────────────────

export const NumberInput = forwardRef<HTMLInputElement, InputProps>(
  function NumberInput(props, ref) {
    return <Input ref={ref} type="number" {...props} />
  },
)
NumberInput.displayName = 'NumberInput'

// ─────────────────────────────────────────────────────────────
// Select
// ─────────────────────────────────────────────────────────────

export type SelectOption =
  | string
  | { value: string; label: string; disabled?: boolean }

export interface SelectProps
  extends SelectHTMLAttributes<HTMLSelectElement>,
    BaseFieldProps {
  options: SelectOption[]
  placeholder?: string
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  function Select(
    { label, error, hint, required, options, placeholder, className, id, ...props },
    ref,
  ) {
    const fieldId = useFieldId(id, label)
    const errorId = error ? `${fieldId}-error` : undefined
    const hintId = hint && !error ? `${fieldId}-hint` : undefined
    const describedBy = errorId ?? hintId

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <FieldLabel htmlFor={fieldId} required={required}>
            {label}
          </FieldLabel>
        )}
        <div className="relative">
          <select
            ref={ref}
            id={fieldId}
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
            required={required}
            className={cn(
              'w-full appearance-none rounded-lg border px-3 py-2.5 pr-9 font-mono text-xs transition-all',
              'focus:outline-none focus:ring-2',
              error
                ? 'border-red/50 focus:border-red focus:ring-red/10'
                : 'border-border focus:border-cyan/40 focus:ring-cyan/10',
              props.disabled && 'cursor-not-allowed opacity-50',
              className,
            )}
            style={{
              backgroundColor: tokens.bg,
              color: tokens.text,
              borderColor: error ? tokens.red : tokens.border,
            }}
            {...props}
          >
            {placeholder && (
              <option value="" disabled hidden>
                {placeholder}
              </option>
            )}
            {options.map((opt) => {
              const value = typeof opt === 'string' ? opt : opt.value
              const label = typeof opt === 'string' ? opt : opt.label
              const disabled = typeof opt === 'object' ? opt.disabled : undefined
              return (
                <option key={value} value={value} disabled={disabled}>
                  {label}
                </option>
              )
            })}
          </select>
          {/* Custom dropdown arrow (appearance-none hides native) */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[0.55rem]"
            style={{ color: tokens.textDim }}
          >
            ▼
          </span>
        </div>
        {error && <FieldError id={errorId!}>{error}</FieldError>}
        {hint && !error && <FieldHint id={hintId!}>{hint}</FieldHint>}
      </div>
    )
  },
)
Select.displayName = 'Select'

// ─────────────────────────────────────────────────────────────
// Textarea
// ─────────────────────────────────────────────────────────────

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement>,
    BaseFieldProps {
  /** Show character count. Requires `maxLength` to be set. */
  showCount?: boolean
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea(
    {
      label,
      error,
      hint,
      required,
      className,
      id,
      rows = 3,
      showCount = false,
      maxLength,
      value,
      ...props
    },
    ref,
  ) {
    const fieldId = useFieldId(id, label)
    const errorId = error ? `${fieldId}-error` : undefined
    const hintId = hint && !error ? `${fieldId}-hint` : undefined
    const describedBy = errorId ?? hintId

    const currentLength = typeof value === 'string' ? value.length : 0

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <div className="flex items-center justify-between">
            <FieldLabel htmlFor={fieldId} required={required}>
              {label}
            </FieldLabel>
            {showCount && maxLength && (
              <span
                className="font-mono text-[0.55rem]"
                style={{ color: tokens.textDim }}
                aria-hidden="true"
              >
                {currentLength}/{maxLength}
              </span>
            )}
          </div>
        )}
        <textarea
          ref={ref}
          id={fieldId}
          rows={rows}
          maxLength={maxLength}
          value={value}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          required={required}
          className={cn(
            'w-full resize-y rounded-lg border px-3 py-2.5 font-mono text-xs transition-all',
            'focus:outline-none focus:ring-2',
            error
              ? 'border-red/50 focus:border-red focus:ring-red/10'
              : 'border-border focus:border-cyan/40 focus:ring-cyan/10',
            props.disabled && 'cursor-not-allowed opacity-50',
            className,
          )}
          style={{
            backgroundColor: tokens.bg,
            color: tokens.text,
            borderColor: error ? tokens.red : tokens.border,
          }}
          {...props}
        />
        {error && <FieldError id={errorId!}>{error}</FieldError>}
        {hint && !error && <FieldHint id={hintId!}>{hint}</FieldHint>}
      </div>
    )
  },
)
Textarea.displayName = 'Textarea'

// ─────────────────────────────────────────────────────────────
// Checkbox
// ─────────────────────────────────────────────────────────────

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>,
    BaseFieldProps {
  description?: string
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  function Checkbox(
    { label, description, error, required, className, id, ...props },
    ref,
  ) {
    const fieldId = useFieldId(id, label)
    const descId = description ? `${fieldId}-desc` : undefined
    const errorId = error ? `${fieldId}-error` : undefined
    const describedBy = errorId ?? descId

    return (
      <div className="flex items-start gap-3 p-1">
        <div className="flex h-5 items-center">
          <input
            ref={ref}
            id={fieldId}
            type="checkbox"
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
            required={required}
            className={cn(
              'h-4 w-4 rounded border-border text-cyan focus:ring-1 focus:ring-cyan',
              'disabled:cursor-not-allowed disabled:opacity-50',
              className,
            )}
            style={{ accentColor: tokens.cyan }}
            {...props}
          />
        </div>
        <div className="flex flex-col gap-0.5">
          {label && (
            <label
              htmlFor={fieldId}
              className="font-display text-sm font-bold"
              style={{ color: tokens.text }}
            >
              {label}
              {required && (
                <>
                  <span aria-hidden="true" className="ml-1" style={{ color: tokens.red }}>
                    *
                  </span>
                  <span className="sr-only">(required)</span>
                </>
              )}
            </label>
          )}
          {description && (
            <p
              id={descId}
              className="text-[11px] opacity-70"
              style={{ color: tokens.textDim }}
            >
              {description}
            </p>
          )}
          {error && <FieldError id={errorId!}>{error}</FieldError>}
        </div>
      </div>
    )
  },
)
Checkbox.displayName = 'Checkbox'

// ─────────────────────────────────────────────────────────────
// Slider
// ─────────────────────────────────────────────────────────────

export interface SliderProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'required'>,
    Omit<BaseFieldProps, 'required'> {
  valueLabel?: React.ReactNode
}

export const Slider = forwardRef<HTMLInputElement, SliderProps>(
  function Slider(
    { label, valueLabel, error, hint, className, id, ...props },
    ref,
  ) {
    const fieldId = useFieldId(id, label)
    const errorId = error ? `${fieldId}-error` : undefined
    const hintId = hint && !error ? `${fieldId}-hint` : undefined
    const describedBy = errorId ?? hintId

    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          {label && <FieldLabel htmlFor={fieldId}>{label}</FieldLabel>}
          {valueLabel && (
            <span
              className="font-mono text-xs font-bold"
              style={{ color: tokens.cyan }}
            >
              {valueLabel}
            </span>
          )}
        </div>
        <input
          ref={ref}
          id={fieldId}
          type="range"
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          className={cn(
            'h-1.5 w-full cursor-pointer appearance-none rounded-full',
            'bg-border accent-cyan',
            className,
          )}
          style={{ accentColor: tokens.cyan }}
          {...props}
        />
        {error && <FieldError id={errorId!}>{error}</FieldError>}
        {hint && !error && <FieldHint id={hintId!}>{hint}</FieldHint>}
      </div>
    )
  },
)
Slider.displayName = 'Slider'
