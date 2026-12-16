import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import SeverityChart from '../SeverityChart.vue'

function heights(counts: {
  critical: number
  high: number
  moderate: number
  low: number
  info: number
}) {
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0)
  const wrapper = mount(SeverityChart, { props: { counts: { ...counts, total } } })
  return Object.fromEntries(
    wrapper
      .findAll('g.bar')
      .map((bar) => [
        bar.classes().find((name) => name !== 'bar'),
        Number(bar.get('rect').attributes('height')),
      ]),
  )
}

describe('SeverityChart', () => {
  it('draws the largest count as a full bar (120) and the others in proportion', () => {
    expect(heights({ critical: 2, high: 4, moderate: 1, low: 0, info: 3 })).toEqual({
      critical: 60,
      high: 120,
      moderate: 30,
      low: 0,
      info: 90,
    })
  })

  it('rounds to whole units', () => {
    expect(heights({ critical: 1, high: 3, moderate: 0, low: 0, info: 0 })).toMatchObject({
      critical: 40,
      high: 120,
    })
  })

  it('draws no bars (and does not divide by zero) when everything is 0', () => {
    expect(Object.values(heights({ critical: 0, high: 0, moderate: 0, low: 0, info: 0 }))).toEqual([
      0, 0, 0, 0, 0,
    ])
  })

  it('puts the bottom of every bar on the same line', () => {
    const wrapper = mount(SeverityChart, {
      props: { counts: { critical: 1, high: 2, moderate: 0, low: 0, info: 0, total: 3 } },
    })
    const bottoms = wrapper
      .findAll('rect')
      .map((rect) => Number(rect.attributes('y')) + Number(rect.attributes('height')))
    expect(new Set(bottoms).size).toBe(1)
  })

  it('shows the counts as text and describes the chart for screen readers', () => {
    const wrapper = mount(SeverityChart, {
      props: { counts: { critical: 1, high: 2, moderate: 3, low: 4, info: 5, total: 15 } },
    })
    expect(wrapper.get('svg').attributes('role')).toBe('img')
    expect(wrapper.get('title').text()).toBe(
      'Vulnerabilities by severity: 1 critical, 2 high, 3 moderate, 4 low, 5 info',
    )
    expect(wrapper.findAll('text.count').map((text) => text.text())).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ])
  })
})
