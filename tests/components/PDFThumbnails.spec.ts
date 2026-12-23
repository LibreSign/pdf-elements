// SPDX-FileCopyrightText: 2026 LibreCode coop and contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import PDFThumbnails from '../../src/components/PDFThumbnails.vue'
import PDFElements from '../../src/components/PDFElements.vue'
import * as asyncReader from '../../src/utils/asyncReader'

const documents = [{
  name: 'doc',
  file: null,
  pdfDoc: null,
  numPages: 2,
  pages: [Promise.resolve(), Promise.resolve()],
  pageWidths: [100, 200],
  pagesScale: [1, 1],
  allObjects: [[], []],
}]

// happy-dom ships an IntersectionObserver that never reports intersections, so lazy rendering
// is exercised explicitly below; the other tests use the no-observer fallback.
const withoutObserver = () => vi.stubGlobal('IntersectionObserver', undefined)

const mountThumbnails = (props = {}) => mount(PDFThumbnails, {
  props: { documents, width: 100, ...props },
  global: { stubs: { PDFPage: true } },
})

describe('PDFThumbnails', () => {
  beforeEach(withoutObserver)
  afterEach(() => vi.unstubAllGlobals())

  it('renders one thumbnail per page and scales to the configured width', () => {
    const wrapper = mountThumbnails()
    const items = wrapper.findAll('.pdf-thumbnail')
    expect(items).toHaveLength(2)
    const pages = wrapper.findAllComponents({ name: 'PDFPage' })
    expect(pages[0].props('scale')).toBe(1)
    expect(pages[1].props('scale')).toBe(0.5)
  })

  it('marks the current page and emits select on click', async () => {
    const wrapper = mountThumbnails({ currentPage: { docIndex: 0, pageIndex: 1 } })
    const items = wrapper.findAll('.pdf-thumbnail')
    expect(items[0].attributes('aria-current')).toBeUndefined()
    expect(items[1].attributes('aria-current')).toBe('page')
    await items[0].trigger('click')
    expect(wrapper.emitted('select')).toEqual([[{ docIndex: 0, pageIndex: 0 }]])
  })

  const rect = (top: number, bottom: number) => () => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON() {} }) as DOMRect

  const mountInSidebar = (currentPage: { docIndex: number, pageIndex: number }) => {
    const host = document.createElement('aside')
    document.body.appendChild(host)
    const wrapper = mount(PDFThumbnails, {
      attachTo: host,
      props: { documents, width: 100, currentPage },
      global: { stubs: { PDFPage: true } },
    })
    // The scroll container is whatever element directly wraps the <nav>.
    const sidebar = wrapper.element.parentElement as HTMLElement
    let scrollTop = 0
    Object.defineProperty(sidebar, 'scrollTop', { get: () => scrollTop, set: (v) => { scrollTop = v } })
    sidebar.getBoundingClientRect = rect(0, 300)
    return { wrapper, host, getScrollTop: () => scrollTop }
  }

  it('scrolls the sidebar, not the window, when the current page changes', async () => {
    const { wrapper, host, getScrollTop } = mountInSidebar({ docIndex: 0, pageIndex: 0 })
    await wrapper.vm.$nextTick() // let the on-mount scroll settle first
    const target = wrapper.findAll('.pdf-thumbnail')[1].element as HTMLElement
    target.scrollIntoView = vi.fn()
    target.getBoundingClientRect = rect(500, 600)
    await wrapper.setProps({ currentPage: { docIndex: 0, pageIndex: 1 } })
    await wrapper.vm.$nextTick()
    expect(getScrollTop()).toBe(300)
    expect(target.scrollIntoView).not.toHaveBeenCalled()
    wrapper.unmount()
    host.remove()
  })

  it('scrolls the active thumbnail into view when the sidebar mounts', async () => {
    const original = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      return this.classList.contains('pdf-thumbnail--active') ? rect(500, 600)() : rect(0, 300)()
    }
    try {
      const { wrapper, host, getScrollTop } = mountInSidebar({ docIndex: 0, pageIndex: 1 })
      await wrapper.vm.$nextTick()
      expect(getScrollTop()).toBe(300)
      wrapper.unmount()
      host.remove()
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original
    }
  })

  it('renders nothing up front when IntersectionObserver is available', () => {
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    const wrapper = mountThumbnails()
    expect(wrapper.findAllComponents({ name: 'PDFPage' })).toHaveLength(0)
    wrapper.unmount()
  })

  it('resets thumbnails when the documents change', async () => {
    const wrapper = mountThumbnails()
    const before = wrapper.findAll('.pdf-thumbnail')[0].element
    await wrapper.setProps({ documents: [{ ...documents[0], pages: [Promise.resolve()], pageWidths: [100] }] })
    expect(wrapper.findAll('.pdf-thumbnail')).toHaveLength(1)
    expect(wrapper.findAll('.pdf-thumbnail')[0].element).not.toBe(before)
  })
})

// Exercise the actual width producer in PDFElements, not a pre-populated thumbnail fixture.
describe('PDFThumbnails with asynchronous page metadata', () => {
  it('uses the configured width when a visible page resolves later', async () => {
    const makePage = (width: number) => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: width * scale, height: width * scale }),
      render: () => ({ promise: Promise.resolve(), cancel() {} }),
    })
    let resolvePage!: (page: ReturnType<typeof makePage>) => void
    const delayed = new Promise<ReturnType<typeof makePage>>(resolve => { resolvePage = resolve })
    const read = vi.spyOn(asyncReader, 'readAsPDF').mockResolvedValue({
      numPages: 2,
      getPage: (index: number) => index === 1 ? Promise.resolve(makePage(600)) : delayed,
    } as any)
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
    let notify!: IntersectionObserverCallback
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) { notify = callback }
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    const wrapper = mount(PDFElements, {
      props: { initFiles: ['test.pdf'], showThumbnails: true, thumbnailWidth: 120 },
    })
    try {
      await flushPromises()
      const buttons = wrapper.findAll('.pdf-thumbnail')
      expect(buttons).toHaveLength(2)
      notify(buttons.map(button => ({ isIntersecting: true, target: button.element } as IntersectionObserverEntry)), {} as IntersectionObserver)
      await flushPromises()
      expect((buttons[0].find('canvas').element as HTMLCanvasElement).width).toBe(120)
      resolvePage(makePage(1000))
      await flushPromises()
      expect((buttons[1].find('canvas').element as HTMLCanvasElement).width).toBe(120)
    } finally {
      wrapper.unmount()
      context.mockRestore()
      read.mockRestore()
      vi.unstubAllGlobals()
    }
  })
})
