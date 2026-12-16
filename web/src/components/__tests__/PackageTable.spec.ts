import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { AuditPackage } from '@/api/audits'
import PackageTable from '../PackageTable.vue'

const HOSTILE_NAME = '<img src=x onerror=alert(1)>'

const packages: AuditPackage[] = [
  { name: 'lodash', severity: 'high', isDirect: true, range: '<4.17.21', fixAvailable: true },
  {
    name: HOSTILE_NAME,
    severity: 'low',
    isDirect: false,
    range: '<script>x</script>',
    fixAvailable: false,
  },
  { name: 'axios', severity: 'critical', isDirect: false, range: '<1.6.0', fixAvailable: true },
]

const names = (wrapper: ReturnType<typeof mount>) =>
  wrapper.findAll('tbody th').map((cell) => cell.text())

describe('PackageTable', () => {
  it('shows a package named <img src=x onerror=alert(1)> as plain text', () => {
    const wrapper = mount(PackageTable, { props: { packages } })
    expect(wrapper.text()).toContain(HOSTILE_NAME)
    expect(wrapper.text()).toContain('<script>x</script>')
    // No element was built from the text, so onerror can never run
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('script').exists()).toBe(false)
  })

  it('starts sorted by severity, most severe first', () => {
    const wrapper = mount(PackageTable, { props: { packages } })
    expect(names(wrapper)).toEqual(['axios', 'lodash', HOSTILE_NAME])
    expect(wrapper.findAll('thead th')[1]?.attributes('aria-sort')).toBe('descending')
  })

  it('sorts by name A→Z on the first click and Z→A on the second', async () => {
    const wrapper = mount(PackageTable, { props: { packages } })
    const nameHeader = () => wrapper.findAll('thead th')[0]
    await nameHeader()?.get('button').trigger('click')
    expect(names(wrapper)).toEqual([HOSTILE_NAME, 'axios', 'lodash'])
    expect(nameHeader()?.attributes('aria-sort')).toBe('ascending')

    await nameHeader()?.get('button').trigger('click')
    expect(names(wrapper)).toEqual(['lodash', 'axios', HOSTILE_NAME])
    expect(nameHeader()?.attributes('aria-sort')).toBe('descending')
  })

  it('sorts by "fix available", yes first', async () => {
    const wrapper = mount(PackageTable, { props: { packages } })
    await wrapper.findAll('thead th')[3]?.get('button').trigger('click')
    expect(names(wrapper)).toEqual(['axios', 'lodash', HOSTILE_NAME])
  })
})
