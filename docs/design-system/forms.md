# Shared Enterprise Form System (`@plantivo/ui/enterprise-forms`)

Implementation: [enterprise-forms.tsx](../../packages/ui/src/components/enterprise-forms.tsx) built for React Hook Form + Zod (`@plantivo/validation`).

## Field & Utility Inventory

- **Text & Specialized Inputs:** `FormField`, `Input`, `EmailInput`, `PhoneInput`, `NumericInput`, `TextareaInput`, `DateInput`, `TimeInput`, `DateRangeFields`.
- **Exact Numeric Precision Inputs:** `DecimalInput` and `CurrencyInput` preserve string decimal inputs (`inputMode="decimal"`) to avoid IEEE-754 floating-point rounding drift in upcoming engineering, BOM, and accounting modules.
- **Selection & Toggles:** `SelectField`, `SearchableSelect`, `MultiSelectField`, `CheckboxField`, `RadioGroupField`, `SwitchField`.
- **Media Upload:** `FileUploadField` and `ImageUploadField` (client-side 2 MB size & MIME guard, paired with server magic-byte verification for PNG/JPEG/WebP).
- **Layout, Action & Safety:** `FormSection`, `SubmitButton` (automatic pending spinner & double-submit disable), `UnsavedChangesDialog`, `mapSafeAuthErrorMessage`.
