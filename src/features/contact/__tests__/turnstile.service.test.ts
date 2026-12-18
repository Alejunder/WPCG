import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))

import { verifyTurnstileToken } from '../services/turnstile'
import { ContactError } from '../types'

describe('verifyTurnstileToken', () => {
  const originalSecret = process.env.TURNSTILE_SECRET_KEY

  beforeEach(() => {
    vi.restoreAllMocks()
    process.env.TURNSTILE_SECRET_KEY = '  0x4_test_secret_key\n'
  })

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.TURNSTILE_SECRET_KEY
    } else {
      process.env.TURNSTILE_SECRET_KEY = originalSecret
    }
  })

  it('sends a JSON POST request with Content-Type: application/json and trimmed secret', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const result = await verifyTurnstileToken('tok_valid', '203.0.113.5')

    expect(result).toEqual({ success: true })
    expect(fetchMock).toHaveBeenCalledWith(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          secret: '0x4_test_secret_key',
          response: 'tok_valid',
          remoteip: '203.0.113.5',
        }),
      },
    )
  })

  it('omits remoteip when missing or "unknown"', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true }), { status: 200 }),
    )

    await verifyTurnstileToken('tok_valid', 'unknown')

    expect(fetchMock).toHaveBeenCalledWith(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      expect.objectContaining({
        body: JSON.stringify({
          secret: '0x4_test_secret_key',
          response: 'tok_valid',
        }),
      }),
    )
  })

  it('returns { success: false } and logs error-codes when verification is rejected', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ success: false, 'error-codes': ['invalid-input-secret'] }),
        { status: 200 },
      ),
    )
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await verifyTurnstileToken('tok_bad')

    expect(result).toEqual({ success: false })
    expect(errorSpy).toHaveBeenCalledWith(
      '[contact.turnstile] verification rejected',
      ['invalid-input-secret'],
    )
  })

  it('throws ContactError with status and response body detail on non-2xx responses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('{"error-codes":["bad-request"]}', { status: 400 }),
    )

    let caught: unknown
    try {
      await verifyTurnstileToken('tok_bad')
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(ContactError)
    expect(caught).toMatchObject({
      code: 'TURNSTILE_FAILED',
      message: expect.stringContaining('Turnstile responded 400'),
    })
    expect((caught as Error).message).toContain('bad-request')
    expect((caught as Error).message).not.toContain('0x4_test_secret_key')
  })

  it('throws ContactError when TURNSTILE_SECRET_KEY is missing or blank', async () => {
    process.env.TURNSTILE_SECRET_KEY = '   '
    const fetchMock = vi.spyOn(globalThis, 'fetch')

    await expect(verifyTurnstileToken('tok_any')).rejects.toMatchObject({
      code: 'TURNSTILE_FAILED',
      message: 'Missing TURNSTILE_SECRET_KEY',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('throws ContactError when fetch rejects with a network error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'))

    await expect(verifyTurnstileToken('tok_any')).rejects.toMatchObject({
      code: 'TURNSTILE_FAILED',
    })
  })
})
