import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ScanForm from '../ScanForm.vue'

async function submit(url: string) {
  const wrapper = mount(ScanForm)
  await wrapper.get('input').setValue(url)
  await wrapper.get('form').trigger('submit')
  return wrapper
}

describe('ScanForm', () => {
  it.each(['https://example.com', 'http://example.com/path?q=1', 'https://sub.example.org:8443/'])(
    'emits submit for the valid URL %s',
    async (url) => {
      const wrapper = await submit(url)
      expect(wrapper.emitted('submit')).toEqual([[url]])
      expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    },
  )

  it('trims spaces before emitting', async () => {
    const wrapper = await submit('  https://example.com  ')
    expect(wrapper.emitted('submit')).toEqual([['https://example.com']])
  })

  it.each([
    ['an ftp URL', 'ftp://x', 'Only http:// and https://'],
    ['a javascript: URL', 'javascript:alert(1)', 'Only http:// and https://'],
    ['a file: URL', 'file:///etc/passwd', 'Only http:// and https://'],
    ['a URL without a host', 'http://', 'Enter a full URL'],
    ['text without a scheme', 'example.com', 'Enter a full URL'],
    ['an empty field', '   ', 'Enter a URL'],
    ['a 3000-character URL', `https://example.com/${'a'.repeat(2980)}`, 'too long'],
  ])('refuses %s and shows an error', async (_label, url, message) => {
    const wrapper = await submit(url)
    expect(wrapper.emitted('submit')).toBeUndefined()
    const error = wrapper.get('[role="alert"]')
    expect(error.text()).toContain(message)
    // The error is linked to the input, so a screen reader reads it with the field
    expect(wrapper.get('input').attributes('aria-describedby')).toBe(error.attributes('id'))
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
  })

  it('accepts exactly 2048 characters', async () => {
    const url = `https://example.com/${'a'.repeat(2048 - 'https://example.com/'.length)}`
    const wrapper = await submit(url)
    expect(wrapper.emitted('submit')).toEqual([[url]])
  })

  it('shows no error before the user has typed or submitted', () => {
    const wrapper = mount(ScanForm)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('while busy: the button is disabled and says "Scanning…", and submit is ignored', async () => {
    const wrapper = mount(ScanForm, { props: { busy: true } })
    await wrapper.get('input').setValue('https://example.com')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('submit')).toBeUndefined()
    expect(wrapper.get('button').text()).toBe('Scanning…')
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
  })
})
