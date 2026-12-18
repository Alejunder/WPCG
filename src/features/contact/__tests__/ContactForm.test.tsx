import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { forwardRef, useEffect, useImperativeHandle } from 'react'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const resetTurnstile = vi.fn()

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))

vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: forwardRef(function MockTurnstile(
    { onSuccess }: { onSuccess?: (token: string) => void },
    ref,
  ) {
    useImperativeHandle(ref, () => ({ reset: resetTurnstile }))
    useEffect(() => {
      onSuccess?.('tok_test')
    }, [onSuccess])
    return <div data-testid="turnstile-widget" />
  }),
}))

vi.mock('../actions/sendContact', () => ({
  sendContact: vi.fn(),
}))

import ContactForm from '../components/ContactForm'
import { sendContact } from '../actions/sendContact'

const mockedSendContact = vi.mocked(sendContact)

async function fillForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/labelName/i), 'Jane Smith')
  await user.type(screen.getByLabelText(/labelEmail/i), 'bad-email')
  await user.type(screen.getByLabelText(/labelPhone/i), '+34 600 000 000')
  await user.type(screen.getByLabelText(/labelCompany/i), 'Acme Corp')
  await user.type(screen.getByLabelText(/labelSubject/i), 'Office refurbishment')
  await user.type(
    screen.getByLabelText(/labelMessage/i),
    'Tell us about your project requirements in detail please.',
  )
  await user.click(screen.getByRole('checkbox'))
}

describe('ContactForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('preserves all entered field values when the server action returns a validation error', async () => {
    mockedSendContact.mockResolvedValue({
      status: 'error',
      message: 'errValidation',
      fieldErrors: { email: ['errEmailInvalid'] },
    })

    const user = userEvent.setup()
    render(<ContactForm />)

    await fillForm(user)
    await user.click(screen.getByRole('button', { name: 'submit' }))

    expect(await screen.findByText('errValidation')).toBeInTheDocument()
    expect(await screen.findByText('errEmailInvalid')).toBeInTheDocument()

    expect(screen.getByLabelText(/labelName/i)).toHaveValue('Jane Smith')
    expect(screen.getByLabelText(/labelEmail/i)).toHaveValue('bad-email')
    expect(screen.getByLabelText(/labelPhone/i)).toHaveValue('+34 600 000 000')
    expect(screen.getByLabelText(/labelCompany/i)).toHaveValue('Acme Corp')
    expect(screen.getByLabelText(/labelSubject/i)).toHaveValue('Office refurbishment')
    expect(screen.getByLabelText(/labelMessage/i)).toHaveValue(
      'Tell us about your project requirements in detail please.',
    )
    expect(screen.getByRole('checkbox')).toBeChecked()
  })

  it('preserves values and resets Turnstile when the server action returns a generic or Turnstile error', async () => {
    mockedSendContact.mockResolvedValue({
      status: 'error',
      message: 'errTurnstile',
    })

    const user = userEvent.setup()
    render(<ContactForm />)

    await fillForm(user)
    await user.click(screen.getByRole('button', { name: 'submit' }))

    expect(await screen.findByText('errTurnstile')).toBeInTheDocument()
    expect(resetTurnstile).toHaveBeenCalledOnce()
    expect(screen.getByLabelText(/labelName/i)).toHaveValue('Jane Smith')
    expect(screen.getByLabelText(/labelMessage/i)).toHaveValue(
      'Tell us about your project requirements in detail please.',
    )
    expect(screen.getByRole('checkbox')).toBeChecked()
  })

  it('clears a field error when the user edits that field', async () => {
    mockedSendContact.mockResolvedValue({
      status: 'error',
      message: 'errValidation',
      fieldErrors: { email: ['errEmailInvalid'] },
    })

    const user = userEvent.setup()
    render(<ContactForm />)

    await fillForm(user)
    await user.click(screen.getByRole('button', { name: 'submit' }))

    expect(await screen.findByText('errEmailInvalid')).toBeInTheDocument()

    await user.type(screen.getByLabelText(/labelEmail/i), '.com')

    await waitFor(() => {
      expect(screen.queryByText('errEmailInvalid')).not.toBeInTheDocument()
    })
  })

  it('renders the success state when the server action succeeds', async () => {
    let resolveAction!: (value: { status: 'success' }) => void
    mockedSendContact.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAction = resolve
        }),
    )

    const user = userEvent.setup()
    render(<ContactForm />)

    await fillForm(user)
    await user.click(screen.getByRole('button', { name: 'submit' }))

    // Pending state is reflected while the server action is in flight.
    expect(await screen.findByRole('button', { name: 'submitting' })).toBeDisabled()

    resolveAction({ status: 'success' })

    expect(await screen.findByText('successHeadline')).toBeInTheDocument()
    expect(screen.getByText('successSub')).toBeInTheDocument()

    const [, submittedFormData] = mockedSendContact.mock.calls[0]
    expect(submittedFormData.get('name')).toBe('Jane Smith')
    expect(submittedFormData.get('email')).toBe('bad-email')
    expect(submittedFormData.get('phone')).toBe('+34 600 000 000')
    expect(submittedFormData.get('company')).toBe('Acme Corp')
    expect(submittedFormData.get('subject')).toBe('Office refurbishment')
    expect(submittedFormData.get('message')).toBe(
      'Tell us about your project requirements in detail please.',
    )
    expect(submittedFormData.get('privacyAccepted')).toBe('on')
    expect(submittedFormData.get('locale')).toBe('en')
    expect(submittedFormData.get('turnstileToken')).toBe('tok_test')
  })
})
