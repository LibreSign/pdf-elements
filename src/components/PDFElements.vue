<!--
SPDX-FileCopyrightText: 2026 LibreCode coop and contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
  <div :style="{ width, height }" class="pdf-elements-root" :class="{ 'pdf-elements-root--thumbnails': showThumbnails }">
    <aside v-if="showThumbnails && pdfDocuments.length" ref="thumbnailsSidebar" class="thumbnails-sidebar">
      <PDFThumbnails
        ref="thumbnails"
        :documents="pdfDocuments"
        :current-page="currentVisiblePage"
        :width="thumbnailWidth"
        @select="goToPage($event.pageIndex, $event.docIndex)"
      />
    </aside>
    <div
      v-if="pdfDocuments.length"
      class="pages-container"
    >
      <div v-for="(pdfDoc, docIndex) in pdfDocuments" :key="docIndex">
        <div v-for="(page, pIndex) in pdfDoc.pages" :key="`${docIndex}-${pIndex}`" class="page-slot">
          <div class="page-wrapper"
            @mousedown="selectPage(docIndex, pIndex)"
            @touchstart="selectPage(docIndex, pIndex)">
            <div class="page-canvas" :class="{ 'shadow-outline': docIndex === selectedDocIndex && pIndex === selectedPageIndex }">
              <PDFPage
                :ref="`page${docIndex}-${pIndex}`"
                :page="page"
                :scale="scale"
                @onMeasure="onMeasure($event, docIndex, pIndex)"
                @onGeometry="onGeometry(docIndex, pIndex, $event)"
              />
                <div
                class="overlay"
                :role="isAddingMode ? 'button' : undefined"
                :tabindex="isAddingMode ? 0 : -1"
                :aria-label="isAddingMode ? getOverlayAriaLabel(docIndex, pIndex) : undefined"
                @mousemove="handleMouseMove"
                @touchmove="handleMouseMove"
                @click="handleOverlayClick(docIndex, pIndex, $event)"
                @touchend="handleOverlayClick(docIndex, pIndex, $event)"
                @keydown="handleOverlayKeyDown(docIndex, pIndex, $event)"
              >
                <div
                  v-if="isAddingMode && previewPageDocIndex === docIndex && previewPageIndex === pIndex && previewElement && previewVisible"
                  class="preview-element"
                  aria-hidden="true"
                  :style="{
                    left: `${previewPosition.x * previewScale.x}px`,
                    top: `${previewPosition.y * previewScale.y}px`,
                    width: `${previewElement.width * previewScale.x}px`,
                    height: `${previewElement.height * previewScale.y}px`,
                  }"
                >
                  <slot
                    :name="previewElement.type ? `element-${previewElement.type}` : 'custom'"
                    :object="previewElement"
                    :isSelected="false"
                  >
                    <slot
                      name="custom"
                      :object="previewElement"
                      :isSelected="false"
                    />
                  </slot>
                </div>

                <DraggableElement
                  v-for="object in pdfDoc.allObjects[pIndex]"
                  :key="object.id"
                  :ref="`draggable${docIndex}-${pIndex}-${object.id}`"
                  :object="object"
                  :pages-scale="getDisplayedPageScale(docIndex, pIndex)"
                  :page-width="getPageWidth(docIndex, pIndex)"
                  :page-height="getPageHeight(docIndex, pIndex)"
                  :read-only="readOnly"
                  :on-update="(payload) => updateObject(docIndex, object.id, payload)"
                  :on-delete="() => deleteObject(docIndex, object.id)"
                  :on-duplicate="() => duplicateObject(docIndex, object.id)"
                  :on-drag-start="(mouseX, mouseY, pointerOffset, dragShift) => startDraggingElement(docIndex, pIndex, object, mouseX, mouseY, pointerOffset, dragShift)"
                  :on-drag-move="updateDraggingPosition"
                  :on-drag-end="stopDraggingElement"
                  :is-being-dragged-globally="isDraggingElement && draggingObject && draggingObject.id === object.id"
                  :dragging-client-pos="draggingClientPosition"
                  :current-doc-index="docIndex"
                  :current-page-index="pIndex"
                  :global-drag-doc-index="draggingDocIndex"
                  :global-drag-page-index="draggingPageIndex"
                  :show-selection-ui="showSelectionHandles && !hideSelectionUI && object.resizable !== false"
                  :show-default-actions="showElementActions && !hideSelectionUI"
                  :ignore-click-outside-selectors="ignoreClickOutsideSelectors"
                >
                  <template #default="slotProps">
                    <slot
                      :name="slotProps.object.type ? `element-${slotProps.object.type}` : 'custom'"
                      :object="slotProps.object"
                      :onDelete="slotProps.onDelete"
                      :onResize="slotProps.onResize"
                    >
                      <slot
                        name="custom"
                        :object="slotProps.object"
                        :onDelete="slotProps.onDelete"
                        :onResize="slotProps.onResize"
                      />
                    </slot>
                  </template>
                  <template #actions="slotProps">
                    <slot name="actions" v-bind="slotProps" />
                  </template>
                </DraggableElement>
              </div>
            </div>
            <div v-if="showPageFooter" class="page-footer">
              <span>{{ pdfDoc.name }}</span>
              <span>{{ formatPageNumber(pIndex + 1, pdfDoc.numPages) }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="isDraggingElement && draggingObject"
      class="drag-portal"
      :style="{
        position: 'fixed',
        left: `${draggingClientPosition.x}px`,
        top: `${draggingClientPosition.y}px`,
        width: `${draggingObject.width * draggingScale}px`,
        height: `${draggingObject.height * draggingScale}px`,
        pointerEvents: 'none',
      }"
    >
      <slot
        :name="draggingObject.type ? `element-${draggingObject.type}` : 'custom'"
        :object="draggingObject"
        :isSelected="false"
      >
        <slot
          name="custom"
          :object="draggingObject"
          :isSelected="false"
        />
      </slot>
    </div>

  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType, markRaw, reactive } from 'vue'
import PDFPage from './PDFPage.vue'
import PDFThumbnails from './PDFThumbnails.vue'
import DraggableElement from './DraggableElement.vue'
import { readAsPDF, readAsArrayBuffer } from '../utils/asyncReader'
import { clampPosition, getVisibleArea } from '../utils/geometry'
import { getViewportWindow, isPageInViewport, findMostVisiblePage } from '../utils/pageBounds'
import { objectIdExistsInDoc, findObjectPageIndex, updateObjectInDoc, removeObjectFromDoc } from '../utils/objectStore'
import { getCachedMeasurement } from '../utils/measurements'
import type { PDFDocumentEntry, PDFElementObject, PDFElementsAddingEndedPayload } from '../types'

export default defineComponent({
  name: 'PDFElements',
  emits: ['pdf-elements:end-init', 'pdf-elements:delete-object', 'pdf-elements:object-click', 'pdf-elements:adding-ended', 'pdf-elements:page-change'],
  components: {
    PDFPage,
    PDFThumbnails,
    DraggableElement,
  },
  props: {
    width: {
      type: String,
      default: '100%',
    },
    height: {
      type: String,
      default: '100%',
    },
    initFiles: {
      type: Array as PropType<
        (string | Blob | ArrayBuffer | ArrayBufferView | Record<string, unknown>)[]
      >,
      default: () => [],
    },
    initFileNames: {
      type: Array as PropType<string[]>,
      default: () => [],
    },
    initialScale: {
      type: Number,
      default: 1,
    },
    showPageFooter: {
      type: Boolean,
      default: true,
    },
    showThumbnails: {
      type: Boolean,
      default: false,
    },
    thumbnailWidth: {
      type: Number,
      default: 120,
    },
    hideSelectionUI: {
      type: Boolean,
      default: false,
    },
    showSelectionHandles: {
      type: Boolean,
      default: true,
    },
    showElementActions: {
      type: Boolean,
      default: true,
    },
    readOnly: {
      type: Boolean,
      default: false,
    },
    emitObjectClick: {
      type: Boolean,
      default: false,
    },
    ignoreClickOutsideSelectors: {
      type: Array as PropType<string[]>,
      default: () => [],
    },
    pageCountFormat: {
      type: String,
      default: '{currentPage} of {totalPages}',
    },
    autoFitZoom: {
      type: Boolean,
      default: false,
    },
    pageAriaLabel: {
      type: Function as PropType<(info: { docIndex: number; docName: string; totalDocs: number; pageNumber: number; totalPages: number; isAddingMode: boolean }) => string>,
      default: null,
    },
    pdfjsOptions: {
      type: Object as PropType<Record<string, unknown>>,
      default: () => ({}),
    },
  },
  data() {
    return {
      scale: this.initialScale,
      pdfDocuments: [] as PDFDocumentEntry[],
      selectedDocIndex: -1,
      selectedPageIndex: -1,
      isAddingMode: false,
      previewElement: null as PDFElementObject | null,
      previewPosition: { x: 0, y: 0 },
      previewScale: { x: 1, y: 1 },
      previewPageDocIndex: -1,
      previewPageIndex: -1,
      previewVisible: false,
      hoverRafId: 0,
      pendingHoverClientPos: null as { x: number; y: number } | null,
      lastHoverRect: null as DOMRect | null,
      addingListenersAttached: false,
      isPinching: false,
      pinchStartDistance: 0,
      pinchStartScale: this.initialScale,
      pinchAnchor: { x: 0, y: 0 },
      pinchCenter: { x: 0, y: 0 },
      suppressTouchClickUntil: 0,
      dragRafId: 0,
      pendingDragClientPos: null as { x: number; y: number } | null,
      pageBoundsVersion: 0,
      lastScrollTop: 0,
      currentVisiblePage: null as { docIndex: number; pageIndex: number } | null,
      currentPageRafId: 0,
      resizeObserver: null as ResizeObserver | null,
      pendingNavigation: null as { docIndex: number; pageIndex: number } | null,
      // Scale at which each page last reserved its size; a page is ready when it matches the current scale.
      _geometryReady: markRaw({}) as Record<string, number>,
      _pageEntries: markRaw([]) as Array<{ docIndex: number; pageIndex: number }>,
      _pageEntryIndex: markRaw({}) as Record<string, number>,
      _pageEntriesSource: null as unknown,
      lastClientWidth: 0,
      nextObjectCounter: 0,
      isDraggingElement: false,
      draggingObject: null as PDFElementObject | null,
      draggingDocIndex: -1,
      draggingPageIndex: -1,
      draggingClientPosition: { x: 0, y: 0 },
      draggingScale: 1,
      draggingInitialMouseOffset: { x: 0, y: 0 },
      draggingElementShift: { x: 0, y: 0 },
      lastMouseClientPos: { x: 0, y: 0 },
      viewportRafId: 0,
      objectIndexCache: markRaw({}) as Record<string, number>,
      zoomRafId: null as number | null,
      wheelZoomRafId: null as number | null,
      boundHandleWheel: null as ((event: WheelEvent) => void) | null,
      boundHandleTouchStart: null as ((event: TouchEvent) => void) | null,
      boundHandleTouchMove: null as ((event: TouchEvent) => void) | null,
      boundHandleTouchEnd: null as ((event: TouchEvent) => void) | null,
      pendingZoomScale: this.initialScale,
      isSyncingScale: false,
      isTouchDevice: false,
      autoFitApplied: false,
      _pagesBoundingRects: markRaw({}) as Record<string, { docIndex: number; pageIndex: number; rect: DOMRect }>,
      _pagesBoundingRectsList: markRaw([]) as { docIndex: number; pageIndex: number; rect: DOMRect }[],
      _pageMeasurementCache: markRaw({}) as Record<string, { width: number; height: number }>,
      _lastPageBoundsScrollTop: 0,
      _lastPageBoundsClientHeight: 0,
    }
  },
  watch: {
    scale(newScale) {
      if (this.isSyncingScale) return
      this.syncScaleState(newScale)
    },
    showThumbnails() {
      this.refitForSidebar()
    },
    thumbnailWidth() {
      this.refitForSidebar()
    },
  },
  mounted() {
    this.isTouchDevice = typeof window !== 'undefined'
      && (
        (window.matchMedia?.('(pointer: coarse)').matches ?? false)
        || 'ontouchstart' in window
        || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
      )
    this.boundHandleWheel = this.handleWheel.bind(this)
    this.boundHandleTouchStart = this.handleTouchStart.bind(this)
    this.boundHandleTouchMove = this.handleTouchMove.bind(this)
    this.boundHandleTouchEnd = this.handleTouchEnd.bind(this)
    this.init()
    window.addEventListener('scroll', this.onViewportScroll, { passive: true })
    window.addEventListener('resize', this.onViewportScroll)
    this.$el?.addEventListener('scroll', this.onViewportScroll, { passive: true })
    // `scroll` does not bubble: capture it to follow a scrollable ancestor hosting the viewer.
    window.addEventListener('scroll', this.onAncestorScroll, { passive: true, capture: true })
    if (typeof ResizeObserver !== 'undefined' && this.$el) {
      this.resizeObserver = markRaw(new ResizeObserver(() => {
        // Also fires when a hidden viewer (e.g. in an inactive tab) becomes visible.
        this.flushPendingNavigation()
        this.scheduleCurrentPageUpdate()
      }))
      this.resizeObserver.observe(this.$el)
      for (let el = this.$el.parentElement; el && el !== document.body; el = el.parentElement) {
        this.resizeObserver.observe(el)
      }
    }
    this.$el?.addEventListener('wheel', this.boundHandleWheel, { passive: false })
    this.$el?.addEventListener('touchstart', this.boundHandleTouchStart, { passive: false })
    this.$el?.addEventListener('touchmove', this.boundHandleTouchMove, { passive: false })
    this.$el?.addEventListener('touchend', this.boundHandleTouchEnd)
    this.$el?.addEventListener('touchcancel', this.boundHandleTouchEnd)
  },
  beforeUnmount() {
    if (this.zoomRafId) {
      cancelAnimationFrame(this.zoomRafId)
    }
    if (this.wheelZoomRafId) {
      cancelAnimationFrame(this.wheelZoomRafId)
      this.wheelZoomRafId = null
    }
    if (this.boundHandleWheel) {
      this.$el?.removeEventListener('wheel', this.boundHandleWheel)
    }
    if (this.boundHandleTouchStart) {
      this.$el?.removeEventListener('touchstart', this.boundHandleTouchStart)
    }
    if (this.boundHandleTouchMove) {
      this.$el?.removeEventListener('touchmove', this.boundHandleTouchMove)
    }
    if (this.boundHandleTouchEnd) {
      this.$el?.removeEventListener('touchend', this.boundHandleTouchEnd)
      this.$el?.removeEventListener('touchcancel', this.boundHandleTouchEnd)
    }
    this.detachAddingListeners()
    window.removeEventListener('scroll', this.onViewportScroll)
    window.removeEventListener('scroll', this.onAncestorScroll, { capture: true })
    window.removeEventListener('resize', this.onViewportScroll)
    this.$el?.removeEventListener('scroll', this.onViewportScroll)
    if (this.viewportRafId) {
      window.cancelAnimationFrame(this.viewportRafId)
      this.viewportRafId = 0
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect()
      this.resizeObserver = null
    }
    if (this.currentPageRafId) {
      window.cancelAnimationFrame(this.currentPageRafId)
      this.currentPageRafId = 0
    }
    if (this.hoverRafId) {
      window.cancelAnimationFrame(this.hoverRafId)
      this.hoverRafId = 0
    }
    if (this.dragRafId) {
      window.cancelAnimationFrame(this.dragRafId)
      this.dragRafId = 0
    }
  },
  methods: {
    syncScaleState(nextScale) {
      const normalizedScale = this.clampZoomScale(Number(nextScale) || 1)
      if (this.scale !== normalizedScale) {
        this.isSyncingScale = true
        this.scale = normalizedScale
        this.isSyncingScale = false
      }
      this.pendingZoomScale = normalizedScale
      this.pdfDocuments.forEach((doc) => {
        doc.pagesScale = doc.pagesScale.map(() => normalizedScale)
      })
      this._pageMeasurementCache = markRaw({})
      this.cachePageBounds()
    },

    async init() {
      if (!this.initFiles || this.initFiles.length === 0) return
      const docs: PDFDocumentEntry[] = []
      this.autoFitApplied = false

      for (let i = 0; i < this.initFiles.length; i++) {
        const file = this.initFiles[i]
        const name = this.initFileNames[i] || `document-${i + 1}.pdf`

        let pdfDoc
        if (file instanceof Blob) {
          const buffer = await readAsArrayBuffer(file)
          pdfDoc = await readAsPDF({ data: buffer }, this.pdfjsOptions)
        } else {
          pdfDoc = await readAsPDF(file, this.pdfjsOptions)
        }

        const pages = []
        // Page metadata can arrive after a thumbnail has started rendering.
        const pageWidths = reactive(Array<number>(pdfDoc.numPages).fill(0))
        const pageHeights = reactive(Array<number>(pdfDoc.numPages).fill(0))
        for (let p = 1; p <= pdfDoc.numPages; p++) {
          const pagePromise = pdfDoc.getPage(p)
          pagePromise.then((page) => {
            const viewport = page.getViewport({ scale: 1 })
            pageWidths.splice(p - 1, 1, viewport.width)
            pageHeights.splice(p - 1, 1, viewport.height)
            if (this.autoFitZoom) {
              this.scheduleAutoFitZoom()
            }
          })
          pages.push(pagePromise)
        }

        const rawPages = markRaw(pages)

        docs.push({
          name,
          file,
          pdfDoc: markRaw(pdfDoc),
          numPages: pdfDoc.numPages,
          pages: rawPages,
          pageWidths,
          pageHeights,
          pagesScale: Array(pdfDoc.numPages).fill(this.scale),
          allObjects: Array(pdfDoc.numPages).fill(0).map(() => []),
        })
      }

      this.pdfDocuments = docs
      this._pageMeasurementCache = markRaw({})
      this._geometryReady = markRaw({})
      this.currentVisiblePage = null
      this.pendingNavigation = null
      if (docs.length) {
        this.selectedDocIndex = 0
        this.selectedPageIndex = 0
        this.$emit('pdf-elements:end-init', { docsCount: docs.length })
        this.$nextTick(() => {
          this.updateCurrentPage()
          if (this.autoFitZoom) {
            this.scheduleAutoFitZoom()
          }
        })
      }
    },

    selectPage(docIndex, pageIndex) {
      this.selectedDocIndex = docIndex
      this.selectedPageIndex = pageIndex
    },

    startDraggingElement(docIndex, pageIndex, object, mouseX, mouseY, pointerOffset, dragShift) {
      this.isDraggingElement = true
      this.draggingObject = { ...object }
      this.draggingDocIndex = docIndex
      this.draggingPageIndex = pageIndex
      this.draggingScale = this.getDisplayedPageScale(docIndex, pageIndex)
      this.lastMouseClientPos.x = mouseX
      this.lastMouseClientPos.y = mouseY
      this.draggingElementShift = dragShift && typeof dragShift.x === 'number' && typeof dragShift.y === 'number'
        ? dragShift
        : { x: 0, y: 0 }

      this.cachePageBounds()
      const pageRect = this.getPageRect(docIndex, pageIndex)
      if (pointerOffset && typeof pointerOffset.x === 'number' && typeof pointerOffset.y === 'number') {
        this.draggingInitialMouseOffset.x = pointerOffset.x
        this.draggingInitialMouseOffset.y = pointerOffset.y
        this.draggingClientPosition.x = mouseX - this.draggingInitialMouseOffset.x
        this.draggingClientPosition.y = mouseY - this.draggingInitialMouseOffset.y
      } else if (pageRect) {
        const elementScreenX = pageRect.left + (object.x * this.draggingScale)
        const elementScreenY = pageRect.top + (object.y * this.draggingScale)
        this.draggingInitialMouseOffset.x = mouseX - elementScreenX
        this.draggingInitialMouseOffset.y = mouseY - elementScreenY

        this.draggingClientPosition.x = mouseX - this.draggingInitialMouseOffset.x
        this.draggingClientPosition.y = mouseY - this.draggingInitialMouseOffset.y
      }

    },

    updateDraggingPosition(clientX, clientY) {
      if (!this.isDraggingElement) return

      if (this.pendingDragClientPos) {
        this.pendingDragClientPos.x = clientX
        this.pendingDragClientPos.y = clientY
      } else {
        this.pendingDragClientPos = { x: clientX, y: clientY }
      }
      if (this.dragRafId) return
      this.dragRafId = window.requestAnimationFrame(() => {
        this.dragRafId = 0
        const pending = this.pendingDragClientPos
        if (!pending) return
        this.lastMouseClientPos.x = pending.x
        this.lastMouseClientPos.y = pending.y
        this.draggingClientPosition.x = pending.x - this.draggingInitialMouseOffset.x
        this.draggingClientPosition.y = pending.y - this.draggingInitialMouseOffset.y
      })
    },

    stopDraggingElement() {
      if (this.draggingObject) {
        const objectId = this.draggingObject.id
        const originalDocIndex = this.draggingDocIndex

        const finalPageIndex = this.checkAndMoveObjectPage(
          this.draggingDocIndex,
          objectId,
          this.lastMouseClientPos.x,
          this.lastMouseClientPos.y
        )

        if (finalPageIndex !== undefined) {
          this.$nextTick(() => {
            this.selectPage(originalDocIndex, finalPageIndex)

            const refKey = `draggable${originalDocIndex}-${finalPageIndex}-${objectId}`
            const draggableRefs = this.$refs[refKey]
            if (draggableRefs && Array.isArray(draggableRefs) && draggableRefs[0]) {
              draggableRefs[0].isSelected = true
            }
          })
        }
      }
      this.isDraggingElement = false
      this.draggingObject = null
      this.draggingDocIndex = -1
      this.draggingPageIndex = -1
      this.draggingElementShift = { x: 0, y: 0 }
      this.pendingDragClientPos = null
    },

    startAddingElement(templateObject) {
      if (!this.pdfDocuments.length) return
      this.attachAddingListeners()
      this.isAddingMode = true
      this.previewElement = { ...templateObject }
      this.previewPageDocIndex = 0
      this.previewPageIndex = 0
      this.previewVisible = false
      this.previewScale = { x: 1, y: 1 }
      this.cachePageBounds()
    },

    cachePageBounds() {
      const nextRects = {}
      const nextList = []
      const container = this.$el
      const scrollTop = container?.scrollTop || 0
      const viewHeight = container?.clientHeight || 0
      if (!this.isAddingMode && !this.isDraggingElement &&
        scrollTop === this._lastPageBoundsScrollTop &&
        viewHeight === this._lastPageBoundsClientHeight) {
        return
      }
      this._lastPageBoundsScrollTop = scrollTop
      this._lastPageBoundsClientHeight = viewHeight
      const { minY, maxY } = getViewportWindow(scrollTop, viewHeight)
      for (let docIdx = 0; docIdx < this.pdfDocuments.length; docIdx++) {
        for (let pageIdx = 0; pageIdx < this.pdfDocuments[docIdx].pages.length; pageIdx++) {
          const canvas = this.getPageCanvasElement(docIdx, pageIdx)
          if (!canvas) continue
          if (viewHeight) {
            const wrapper = canvas.closest('.page-wrapper') || canvas
            const offsetTop = wrapper.offsetTop || 0
            const offsetHeight = wrapper.offsetHeight || 0
            if (!isPageInViewport(offsetTop, offsetHeight, minY, maxY)) {
              continue
            }
          }
          const rect = canvas.getBoundingClientRect()
          const entry = {
            docIndex: docIdx,
            pageIndex: pageIdx,
            rect,
          }
          nextRects[`${docIdx}-${pageIdx}`] = entry
          nextList.push(entry)
        }
      }
      this._pagesBoundingRects = markRaw(nextRects)
      this._pagesBoundingRectsList = markRaw(nextList)
      this.pageBoundsVersion++
    },
    cachePageBoundsForPage(docIndex, pageIndex) {
      const canvas = this.getPageCanvasElement(docIndex, pageIndex)
      if (!canvas) return
      const rect = canvas.getBoundingClientRect()
      const nextRects = {
        ...this._pagesBoundingRects,
        [`${docIndex}-${pageIndex}`]: {
          docIndex,
          pageIndex,
          rect,
        },
      }
      this._pagesBoundingRects = markRaw(nextRects)
      this._pagesBoundingRectsList = markRaw(Object.values(nextRects))
      this.pageBoundsVersion++
    },
    getPageBoundsMap() {
      return this._pagesBoundingRects || {}
    },
    getPageBoundsList() {
      return this._pagesBoundingRectsList || []
    },
    getPageRect(docIndex, pageIndex) {
      return this.getPageBoundsMap()[`${docIndex}-${pageIndex}`]?.rect || null
    },
    getPointerPosition(event) {
      if (event?.type?.includes?.('touch')) {
        const touch = event.touches?.[0] || event.changedTouches?.[0]
        return {
          x: touch?.clientX,
          y: touch?.clientY,
        }
      }
      return {
        x: event?.clientX,
        y: event?.clientY,
      }
    },
    getTouchDistance(touches) {
      if (!touches || touches.length < 2) return 0
      const first = touches[0]
      const second = touches[1]
      return Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY)
    },
    getTouchCenter(touches) {
      if (!touches || touches.length < 2) return null
      const first = touches[0]
      const second = touches[1]
      return {
        x: (first.clientX + second.clientX) / 2,
        y: (first.clientY + second.clientY) / 2,
      }
    },
    clampZoomScale(scale) {
      return Math.max(0.5, Math.min(3.0, scale))
    },
    startPinchZoom(event) {
      const container = this.$el
      const center = this.getTouchCenter(event.touches)
      const distance = this.getTouchDistance(event.touches)
      if (!container || !center || !distance) return

      const containerRect = container.getBoundingClientRect()
      const localCenterX = center.x - containerRect.left
      const localCenterY = center.y - containerRect.top
      const currentScale = this.scale || 1

      this.isPinching = true
      this.pinchStartDistance = distance
      this.pinchStartScale = currentScale
      this.pinchCenter = { x: localCenterX, y: localCenterY }
      this.pinchAnchor = {
        x: (container.scrollLeft + localCenterX) / currentScale,
        y: (container.scrollTop + localCenterY) / currentScale,
      }
      this.suppressTouchClickUntil = Date.now() + 300
    },
    applyPinchZoom(nextScale, center) {
      const container = this.$el
      if (!container) return

      this.commitZoom(nextScale)
      container.scrollLeft = Math.max(0, (this.pinchAnchor.x * nextScale) - center.x)
      container.scrollTop = Math.max(0, (this.pinchAnchor.y * nextScale) - center.y)
      this.cachePageBounds()
    },
    handleTouchStart(event) {
      if (event.touches.length !== 2 || this.isAddingMode || this.isDraggingElement) return
      if (event.cancelable) {
        event.preventDefault()
      }
      this.startPinchZoom(event)
    },
    handleTouchMove(event) {
      if (event.touches.length !== 2) return
      if (!this.isPinching) {
        this.startPinchZoom(event)
      }
      if (!this.isPinching) return
      if (event.cancelable) {
        event.preventDefault()
      }

      const container = this.$el
      const center = this.getTouchCenter(event.touches)
      const distance = this.getTouchDistance(event.touches)
      if (!container || !center || !distance || !this.pinchStartDistance) return

      const containerRect = container.getBoundingClientRect()
      const localCenter = {
        x: center.x - containerRect.left,
        y: center.y - containerRect.top,
      }
      const nextScale = this.clampZoomScale(this.pinchStartScale * (distance / this.pinchStartDistance))

      this.pinchCenter = localCenter
      this.applyPinchZoom(nextScale, localCenter)
    },
    handleTouchEnd(event) {
      if (event.touches.length >= 2) {
        this.startPinchZoom(event)
        return
      }
      this.isPinching = false
      this.pinchStartDistance = 0
    },
    updatePreviewFromClientPoint(cursorX, cursorY) {
      let target = null

      if (this.lastHoverRect &&
        cursorX >= this.lastHoverRect.left && cursorX <= this.lastHoverRect.right &&
        cursorY >= this.lastHoverRect.top && cursorY <= this.lastHoverRect.bottom) {
        target = {
          docIndex: this.previewPageDocIndex,
          pageIndex: this.previewPageIndex,
          rect: this.lastHoverRect,
        }
      } else {
        const rectEntries = this.getPageBoundsList().length
          ? this.getPageBoundsList()
          : Object.values(this.getPageBoundsMap())
        for (let i = 0; i < rectEntries.length; i++) {
          const entry = rectEntries[i]
          const rect = entry.rect
          if (cursorX >= rect.left && cursorX <= rect.right &&
              cursorY >= rect.top && cursorY <= rect.bottom) {
            target = entry
            break
          }
        }
      }

      if (!target) {
        this.previewVisible = false
        this.previewScale = { x: 1, y: 1 }
        this.lastHoverRect = null
        return false
      }

      this.previewPageDocIndex = target.docIndex
      this.previewPageIndex = target.pageIndex
      this.lastHoverRect = target.rect
      const canvasEl = this.getPageCanvasElement(target.docIndex, target.pageIndex)
      const pagesScale = this.pdfDocuments[target.docIndex]?.pagesScale?.[target.pageIndex] || 1
      const renderWidth = canvasEl?.width || target.rect.width
      const renderHeight = canvasEl?.height || target.rect.height
      const layoutScaleX = renderWidth ? target.rect.width / renderWidth : 1
      const layoutScaleY = renderHeight ? target.rect.height / renderHeight : 1
      const relX = (cursorX - target.rect.left) / layoutScaleX / pagesScale
      const relY = (cursorY - target.rect.top) / layoutScaleY / pagesScale

      const pageWidth = renderWidth / pagesScale
      const pageHeight = renderHeight / pagesScale
      this.previewScale.x = pagesScale
      this.previewScale.y = pagesScale
      let x = relX - this.previewElement.width / 2
      let y = relY - this.previewElement.height / 2

      x = Math.max(0, Math.min(x, pageWidth - this.previewElement.width))
      y = Math.max(0, Math.min(y, pageHeight - this.previewElement.height))

      this.previewPosition.x = x
      this.previewPosition.y = y
      this.previewVisible = true
      return true
    },

    getDisplayedPageScale(docIndex, pageIndex) {
      void this.pageBoundsVersion
      const doc = this.pdfDocuments[docIndex]
      if (!doc) return 1
      const baseWidth = doc.pageWidths?.[pageIndex] || 0
      const pageBoundsMap = this.getPageBoundsMap()
      if (!pageBoundsMap[`${docIndex}-${pageIndex}`]) {
        this.cachePageBoundsForPage(docIndex, pageIndex)
      }
      const rectWidth = this.getPageBoundsMap()[`${docIndex}-${pageIndex}`]?.rect?.width || 0
      if (rectWidth && baseWidth) {
        return rectWidth / baseWidth
      }
      if (this.isAddingMode || this.isDraggingElement) {
        const canvas = this.getPageCanvasElement(docIndex, pageIndex)
        const fallbackRectWidth = canvas?.getBoundingClientRect?.().width || 0
        if (fallbackRectWidth && baseWidth) {
          return fallbackRectWidth / baseWidth
        }
      }
      return this.scale || 1
    },
    getPageComponent(docIndex, pageIndex) {
      const pageRef = this.$refs[`page${docIndex}-${pageIndex}`]
      return pageRef && Array.isArray(pageRef) && pageRef[0] ? pageRef[0] : null
    },
    getPageCanvasElement(docIndex, pageIndex) {
      const pageComponent = this.getPageComponent(docIndex, pageIndex)
      return pageComponent ? (pageComponent.$el || pageComponent) : null
    },

    onAncestorScroll(event) {
      const target = event?.target
      if (target && target !== this.$el && target !== document && target.contains?.(this.$el)) {
        this.onViewportScroll()
      }
    },

    onViewportScroll() {
      if (this.viewportRafId) return
      this.viewportRafId = window.requestAnimationFrame(() => {
        const container = this.$el
        const scrollTop = container?.scrollTop || 0
        const clientWidth = container?.clientWidth || 0
        const scrollChanged = scrollTop !== this.lastScrollTop
        const widthChanged = clientWidth !== this.lastClientWidth
        this.lastScrollTop = scrollTop
        this.lastClientWidth = clientWidth

        if (this.isAddingMode || this.isDraggingElement) {
          if (scrollChanged || widthChanged) {
            this.cachePageBounds()
          }
        }
        if (this.autoFitZoom && !this.isAddingMode && !this.isDraggingElement && !this.isPinching) {
          if (clientWidth && widthChanged) {
            this.autoFitApplied = false
            this.scheduleAutoFitZoom()
          }
        }
        this.updateCurrentPage()
        this.viewportRafId = 0
      })
    },

    getPageWrapperElement(docIndex, pageIndex) {
      const canvas = this.getPageCanvasElement(docIndex, pageIndex)
      return canvas?.closest?.('.page-wrapper') || canvas || null
    },

    /** Ordered list of every page, rebuilt only when the document set changes. */
    getPageEntries() {
      if (this._pageEntriesSource !== this.pdfDocuments) {
        const entries = []
        const index = {}
        this.pdfDocuments.forEach((doc, docIndex) => {
          for (let pageIndex = 0; pageIndex < doc.pages.length; pageIndex++) {
            index[`${docIndex}-${pageIndex}`] = entries.length
            entries.push({ docIndex, pageIndex })
          }
        })
        this._pageEntries = markRaw(entries)
        this._pageEntryIndex = markRaw(index)
        this._pageEntriesSource = this.pdfDocuments
      }
      return this._pageEntries
    },

    isPageGeometryReady(docIndex, pageIndex) {
      return this._geometryReady[`${docIndex}-${pageIndex}`] === this.scale
    },

    isLayoutComplete() {
      return this.getPageEntries().every((entry) => this.isPageGeometryReady(entry.docIndex, entry.pageIndex))
    },

    /** A page's position depends on every page before it, so all of them need their geometry. */
    isNavigationReady(docIndex, pageIndex) {
      const entries = this.getPageEntries()
      const last = this._pageEntryIndex[`${docIndex}-${pageIndex}`]
      for (let i = 0; i <= last; i++) {
        if (!this.isPageGeometryReady(entries[i].docIndex, entries[i].pageIndex)) return false
      }
      return true
    },

    /**
     * The element that actually scrolls the pages: the viewer itself when it has a
     * bounded height, otherwise the nearest scrollable ancestor, or the window (null).
     */
    getScrollContainer() {
      const root = this.$el
      if (!root) return null
      let el = root
      while (el && el !== document.body && el !== document.documentElement) {
        const scrollable = el === root || /(auto|scroll)/.test(window.getComputedStyle(el).overflowY)
        if (scrollable && el.scrollHeight > el.clientHeight + 1) return el
        el = el.parentElement
      }
      return null
    },

    getScrollViewport(container) {
      if (container) {
        const rect = container.getBoundingClientRect()
        return { top: rect.top, left: rect.left, width: container.clientWidth || 0, height: container.clientHeight || 0, scrollTop: container.scrollTop || 0 }
      }
      const viewport = { top: 0, left: 0, width: window.innerWidth || 0, height: window.innerHeight || 0, scrollTop: window.scrollY || 0 }
      // Only the window scrolls vertically, but a viewer with its own horizontal overflow still clips the pages.
      const root = this.$el
      if (root?.getBoundingClientRect && /(auto|scroll|hidden)/.test(window.getComputedStyle(root).overflowX)) {
        const rect = root.getBoundingClientRect()
        const left = Math.max(0, rect.left || 0)
        const right = Math.min(viewport.width, rect.right || 0)
        if (right > left) {
          viewport.left = left
          viewport.width = right - left
        }
      }
      return viewport
    },

    /**
     * A viewer that scrolls on its own and has a height that does not follow its content
     * (explicit length or max-height) may start to overflow once more pages report their size.
     * An auto-height viewer never does: the window scrolls instead.
     */
    hasBoundedHeight() {
      const root = this.$el
      if (!root) return false
      const style = window.getComputedStyle(root)
      if (!/(auto|scroll)/.test(style.overflowY)) return false
      const maxHeight = style.maxHeight
      const height = root.style?.height
      // A percentage only bounds the viewer when its parent is bounded, which is not known here.
      return (!!maxHeight && maxHeight !== 'none') || (!!height && height !== 'auto' && !height.endsWith('%'))
    },

    /** The PDF page box only: the wrapper also holds the footer, which is not page content. */
    getPageBoundsElement(docIndex, pageIndex) {
      return this.getPageCanvasElement(docIndex, pageIndex) || this.getPageWrapperElement(docIndex, pageIndex)
    },

    getPageViewportRect(docIndex, pageIndex, containerRect) {
      const element = this.getPageBoundsElement(docIndex, pageIndex)
      if (!element?.getBoundingClientRect) return null
      const rect = element.getBoundingClientRect()
      return {
        docIndex,
        pageIndex,
        top: rect.top - containerRect.top,
        bottom: rect.bottom - containerRect.top,
        left: (rect.left ?? 0) - (containerRect.left ?? 0),
        right: (rect.right ?? rect.left ?? 0) - (containerRect.left ?? 0),
      }
    },

    getCurrentPage() {
      if (!this.$el?.getBoundingClientRect) return null
      const entries = this.getPageEntries()
      if (!entries.length) return null
      const containerRect = this.getScrollViewport(this.getScrollContainer())
      const viewHeight = containerRect.height
      const viewWidth = containerRect.width
      const rectAt = (i) => this.getPageViewportRect(entries[i].docIndex, entries[i].pageIndex, containerRect)

      // Pages are stacked in document order: start from the last known page and
      // only read the pages around the viewport instead of every page.
      const known = this.currentVisiblePage
      let first = known ? (this._pageEntryIndex[`${known.docIndex}-${known.pageIndex}`] ?? 0) : 0
      while (first > 0) {
        const previous = rectAt(first - 1)
        if (!previous || previous.bottom <= 0) break
        first--
      }
      while (first < entries.length - 1) {
        const rect = rectAt(first)
        if (rect && rect.bottom > 0) break
        first++
      }

      const rects = []
      for (let i = first; i < entries.length; i++) {
        const rect = rectAt(i)
        if (!rect) continue
        if (rect.top >= viewHeight) break
        if (this.isPageGeometryReady(rect.docIndex, rect.pageIndex)) rects.push(rect)
      }
      // While the layout is unknown (e.g. right after a zoom) keep reporting the known page.
      return findMostVisiblePage(rects, viewHeight, { viewWidth, current: known }) ?? known
    },

    syncThumbnailSidebar() {
      const sidebar = this.$refs.thumbnailsSidebar as HTMLElement | undefined
      if (!sidebar) return
      const root = this.$el as HTMLElement
      const container = this.getScrollContainer()
      const viewport = this.getScrollViewport(container)
      const rootRect = root.getBoundingClientRect()
      // Sticky positioning is relative to the viewer (its nearest overflow
      // container), even when an ancestor or the window actually scrolls.
      const visibleTop = Math.max(rootRect.top, viewport.top, 0)
      const visibleBottom = Math.min(rootRect.top + root.clientHeight,
        viewport.top + viewport.height, window.innerHeight)
      const top = visibleTop - rootRect.top
      const height = visibleBottom - visibleTop
      if (height <= 0) return

      const topStyle = `${top}px`
      const heightStyle = `${height}px`
      if (sidebar.style.top === topStyle && sidebar.style.maxHeight === heightStyle) return
      sidebar.style.top = topStyle
      sidebar.style.maxHeight = heightStyle
      this.$nextTick(() => {
        (this.$refs.thumbnails as InstanceType<typeof PDFThumbnails> | undefined)?.scrollActiveIntoView()
      })
    },

    setCurrentPage(page) {
      this.syncThumbnailSidebar()
      const previous = this.currentVisiblePage
      if (previous && previous.docIndex === page.docIndex && previous.pageIndex === page.pageIndex) return
      this.currentVisiblePage = { docIndex: page.docIndex, pageIndex: page.pageIndex }
      this.$emit('pdf-elements:page-change', { docIndex: page.docIndex, pageIndex: page.pageIndex })
    },

    updateCurrentPage() {
      const page = this.getCurrentPage()
      if (page) this.setCurrentPage(page)
    },

    scheduleCurrentPageUpdate() {
      if (this.currentPageRafId) return
      this.currentPageRafId = window.requestAnimationFrame(() => {
        this.currentPageRafId = 0
        this.flushPendingNavigation()
        this.updateCurrentPage()
      })
    },

    onGeometry(docIndex, pageIndex, e) {
      if (docIndex < 0 || docIndex >= this.pdfDocuments.length) return
      this._geometryReady[`${docIndex}-${pageIndex}`] = e?.scale ?? this.scale
      this.flushPendingNavigation()
      this.scheduleCurrentPageUpdate()
    },

    flushPendingNavigation() {
      const target = this.pendingNavigation
      if (!target || !this.isViewerVisible() || !this.isNavigationReady(target.docIndex, target.pageIndex)) return
      this.settleNavigation(target, this.scrollToPage(target.docIndex, target.pageIndex))
    },

    /** A viewer inside `display: none` (e.g. a hidden tab) has no layout to scroll. */
    isViewerVisible() {
      const el = this.$el
      return typeof el?.checkVisibility === 'function' ? el.checkVisibility() : true
    },

    /** Whether the page is aligned with the top of the scroll viewport (within a pixel). */
    isPageAtTop(docIndex, pageIndex) {
      const wrapper = this.getPageWrapperElement(docIndex, pageIndex)
      if (!wrapper?.getBoundingClientRect) return false
      const viewport = this.getScrollViewport(this.getScrollContainer())
      return Math.abs(wrapper.getBoundingClientRect().top - viewport.top) <= 1
    },

    /**
     * A request that could not reach the page (scroll range clamped while later pages are
     * still unknown) is kept to be corrected once they grow. One that got there is done,
     * so later geometry reports never undo a scroll made by the user.
     */
    settleNavigation(target, scrolled) {
      // While the layout is incomplete, a bounded viewer that does not overflow yet is not the
      // scroll container: the request is kept so it can move to the viewer once it overflows.
      const keep = scrolled && !this.isLayoutComplete() &&
        (!this.isPageAtTop(target.docIndex, target.pageIndex) || (!this.getScrollContainer() && this.hasBoundedHeight()))
      // The request may have been replaced meanwhile (e.g. by a page-change listener).
      if (!keep && this.pendingNavigation === target) this.pendingNavigation = null
    },

    scrollToPage(docIndex, pageIndex) {
      const wrapper = this.getPageWrapperElement(docIndex, pageIndex)
      if (!this.$el?.getBoundingClientRect || !wrapper?.getBoundingClientRect) return false
      const container = this.getScrollContainer()
      const viewport = this.getScrollViewport(container)
      const top = Math.max(0, viewport.scrollTop + wrapper.getBoundingClientRect().top - viewport.top)
      // Instant, so `scroll-behavior: smooth` on the host cannot defer the scroll.
      const target = container || window
      if (typeof target.scrollTo === 'function') {
        target.scrollTo({ top, behavior: 'instant' })
      } else if (container) {
        container.scrollTop = top
      }
      // Explicit navigation makes the page current; it stays current while fully visible.
      this.setCurrentPage({ docIndex, pageIndex })
      return true
    },

    /**
     * Scrolls the page to the top of the viewer. Valid requests are never dropped:
     * when the layout is not known yet, the latest request runs as soon as it is.
     */
    goToPage(pageIndex, docIndex = 0) {
      if (!Number.isInteger(docIndex) || docIndex < 0) return false
      const doc = this.pdfDocuments[docIndex]
      if (!doc || !Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= doc.pages.length) return false
      this.getPageEntries()
      // markRaw keeps the object identity, so it can be told apart from a newer request.
      const request = markRaw({ docIndex, pageIndex })
      this.pendingNavigation = request
      if (!this.isNavigationReady(docIndex, pageIndex)) return true
      if (!this.isViewerVisible()) {
        // Shown again before the resize observer reports it: retry on the next frame.
        this.scheduleCurrentPageUpdate()
        return true
      }
      const scrolled = this.scrollToPage(docIndex, pageIndex)
      this.settleNavigation(request, scrolled)
      return scrolled
    },

    handleMouseMove(event) {
      if (event?.touches?.length > 1 || this.isPinching) return
      if (!this.isAddingMode || !this.previewElement) return
      const { x, y } = this.getPointerPosition(event)
      if (x === undefined || y === undefined) return
      if (this.pendingHoverClientPos) {
        this.pendingHoverClientPos.x = x
        this.pendingHoverClientPos.y = y
      } else {
        this.pendingHoverClientPos = { x, y }
      }
      if (this.hoverRafId) return
      this.hoverRafId = window.requestAnimationFrame(() => {
        this.hoverRafId = 0
        const pending = this.pendingHoverClientPos
        if (!pending) return

        this.updatePreviewFromClientPoint(pending.x, pending.y)
      })
    },
    handleOverlayClick(docIndex, pageIndex, event) {
      if (event?.type?.includes?.('touch') && (this.isPinching || Date.now() < this.suppressTouchClickUntil)) return
      if (!this.emitObjectClick) return

      const { x: clientX, y: clientY } = this.getPointerPosition(event)
      if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return

      this.cachePageBoundsForPage(docIndex, pageIndex)
      const pageRect = this.getPageRect(docIndex, pageIndex)
      if (!pageRect) return

      const pagesScale = this.getDisplayedPageScale(docIndex, pageIndex) || 1
      const relX = (clientX - pageRect.left) / pagesScale
      const relY = (clientY - pageRect.top) / pagesScale

      const doc = this.pdfDocuments?.[docIndex]
      const pageObjects = doc?.allObjects?.[pageIndex] || []
      if (pageObjects.length === 0) return
      let hitObject = null

      for (let i = pageObjects.length - 1; i >= 0; i--) {
        const object = pageObjects[i]
        const x = Number(object.x)
        const y = Number(object.y)
        const width = Number(object.width)
        const height = Number(object.height)
        if (![x, y, width, height].every(Number.isFinite)) {
          continue
        }
        if (relX >= x && relX <= x + width && relY >= y && relY <= y + height) {
          hitObject = object
          break
        }
      }

      if (!hitObject) return

      this.$emit('pdf-elements:object-click', {
        docIndex,
        pageIndex,
        object: hitObject,
        event,
      })
    },

    handleKeyDown(event) {
      if (event.key === 'Escape' && this.isAddingMode) {
        this.cancelAdding({ reason: 'cancelled' })
      }
    },

    emitAddingEnded(payload: PDFElementsAddingEndedPayload) {
      this.$emit('pdf-elements:adding-ended', payload)
    },

    getOverlayAriaLabel(docIndex, pageIndex) {
      const doc = this.pdfDocuments?.[docIndex]
      const docName = doc?.name ?? `Document ${docIndex + 1}`
      const totalDocs = this.pdfDocuments?.length ?? 1
      const totalPages = doc?.numPages ?? 0
      const pageNumber = pageIndex + 1
      if (this.pageAriaLabel) {
        return this.pageAriaLabel({ docIndex, docName, totalDocs, pageNumber, totalPages, isAddingMode: this.isAddingMode })
      }
      const docPrefix = totalDocs > 1 ? `Document ${docIndex + 1} of ${totalDocs} (${docName}), ` : ''
      if (this.isAddingMode) {
        return `${docPrefix}Page ${pageNumber} of ${totalPages}. Press Enter or Space to place here.`
      }
      return `${docPrefix}Page ${pageNumber} of ${totalPages}.`
    },

    handleOverlayKeyDown(docIndex, pageIndex, event) {
      if (!this.isAddingMode || !this.previewElement) return
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()

      const pageWidth = this.getPageWidth(docIndex, pageIndex)
      const pageHeight = this.getPageHeight(docIndex, pageIndex)
      const scale = this.getDisplayedPageScale(docIndex, pageIndex) || 1

      this.previewPageDocIndex = docIndex
      this.previewPageIndex = pageIndex
      this.previewScale = { x: scale, y: scale }
      this.previewPosition = {
        x: Math.round((pageWidth - this.previewElement.width) / 2),
        y: Math.round((pageHeight - this.previewElement.height) / 2),
      }
      this.previewVisible = true
      this.finishAdding()
    },

    handleWheel(event) {
      if (!event.ctrlKey) return
      event.preventDefault()

      const currentScale = this.wheelZoomRafId ? this.pendingZoomScale : this.scale
      const factor = 1 - (event.deltaY * 0.002)
      this.pendingZoomScale = this.clampZoomScale(currentScale * factor)
      if (this.wheelZoomRafId) return
      this.wheelZoomRafId = window.requestAnimationFrame(() => {
        this.wheelZoomRafId = null
        this.commitZoom(this.pendingZoomScale)
      })
    },

    commitZoom(nextScale = this.pendingZoomScale) {
      const newScale = this.clampZoomScale(nextScale || this.scale || 1)
      this.isSyncingScale = true
      this.scale = newScale
      this.isSyncingScale = false
      this.syncScaleState(newScale)
    },

    finishAdding(event) {
      if (!this.isAddingMode || !this.previewElement) return
      if (!this.previewVisible && event) {
        const { x, y } = this.getPointerPosition(event)
        if (Number.isFinite(x) && Number.isFinite(y)) {
          this.updatePreviewFromClientPoint(x, y)
        }
      }
      if (!this.previewVisible) return

      const objectToAdd = {
        ...this.previewElement,
        id: this.generateObjectId(),
        x: Math.round(this.previewPosition.x),
        y: Math.round(this.previewPosition.y),
      }

      const doc = this.pdfDocuments[this.previewPageDocIndex]
      const pageWidth = this.getPageWidth(this.previewPageDocIndex, this.previewPageIndex)
      const pageHeight = this.getPageHeight(this.previewPageDocIndex, this.previewPageIndex)

      if (objectToAdd.x < 0 || objectToAdd.y < 0 ||
          objectToAdd.x + objectToAdd.width > pageWidth ||
          objectToAdd.y + objectToAdd.height > pageHeight) {
        this.cancelAdding({ reason: 'cancelled' })
        return
      }

      doc.allObjects[this.previewPageIndex].push(objectToAdd)

      const pageIndex = this.previewPageIndex
      const docIndex = this.previewPageDocIndex
      const objectId = objectToAdd.id

      this.cancelAdding({
        reason: 'placed',
        object: objectToAdd,
        docIndex,
        pageIndex,
      })

      this.$nextTick(() => {
        const refKey = `draggable${docIndex}-${pageIndex}-${objectId}`
        const draggableRefs = this.$refs[refKey]
        if (draggableRefs && Array.isArray(draggableRefs) && draggableRefs[0]) {
          draggableRefs[0].isSelected = true
        }
      })
    },

    cancelAdding(payload: PDFElementsAddingEndedPayload = { reason: 'cancelled' }) {
      const hadPendingAdd = this.isAddingMode || this.previewElement !== null || this.previewVisible

      this.isAddingMode = false
      this.previewElement = null
      this.previewVisible = false
      this.detachAddingListeners()

      if (hadPendingAdd) {
        this.emitAddingEnded(payload)
      }
    },
    generateObjectId() {
      const counter = this.nextObjectCounter++
      const rand = Math.random().toString(36).slice(2, 8)
      return `obj-${Date.now()}-${counter}-${rand}`
    },
    attachAddingListeners() {
      if (this.addingListenersAttached) return
      this.addingListenersAttached = true
      document.addEventListener('mousemove', this.handleMouseMove)
      document.addEventListener('touchmove', this.handleMouseMove, { passive: true })
      document.addEventListener('mouseup', this.finishAdding)
      document.addEventListener('touchend', this.finishAdding)
      document.addEventListener('keydown', this.handleKeyDown)
    },
    detachAddingListeners() {
      if (!this.addingListenersAttached) return
      this.addingListenersAttached = false
      document.removeEventListener('mousemove', this.handleMouseMove)
      document.removeEventListener('touchmove', this.handleMouseMove)
      document.removeEventListener('mouseup', this.finishAdding)
      document.removeEventListener('touchend', this.finishAdding)
      document.removeEventListener('keydown', this.handleKeyDown)
    },

    addObjectToPage(object, pageIndex = this.selectedPageIndex, docIndex = this.selectedDocIndex) {
      if (docIndex < 0 || docIndex >= this.pdfDocuments.length) return false
      if (pageIndex < 0 || pageIndex >= this.pdfDocuments[docIndex].pages.length) return false

      const doc = this.pdfDocuments[docIndex]
      const pageRef = this.getPageComponent(docIndex, pageIndex)
      if (!pageRef) return false

      let objectToAdd = object
      if (!objectToAdd.id || this.objectIdExists(docIndex, objectToAdd.id)) {
        objectToAdd = { ...objectToAdd, id: this.generateObjectId() }
      }

      const measurement = this.getCachedMeasurement(docIndex, pageIndex, pageRef)
      const pageWidth = measurement.width
      const pageHeight = measurement.height

      if (objectToAdd.x < 0 || objectToAdd.y < 0 ||
          objectToAdd.x + objectToAdd.width > pageWidth ||
          objectToAdd.y + objectToAdd.height > pageHeight) {
        return false
      }

      doc.allObjects[pageIndex].push(objectToAdd)
      this.objectIndexCache[`${docIndex}-${objectToAdd.id}`] = pageIndex
      return true
    },
    objectIdExists(docIndex, objectId) {
      if (!objectId) return false
      const cacheKey = `${docIndex}-${objectId}`
      if (this.objectIndexCache[cacheKey] !== undefined) return true
      const doc = this.pdfDocuments[docIndex]
      return objectIdExistsInDoc(doc, objectId)
    },
    updateObjectInPage(docIndex, pageIndex, objectId, payload) {
      const doc = this.pdfDocuments[docIndex]
      updateObjectInDoc(doc, pageIndex, objectId, payload)
    },
    removeObjectFromPage(docIndex, pageIndex, objectId) {
      const doc = this.pdfDocuments[docIndex]
      removeObjectFromDoc(doc, pageIndex, objectId)
    },

    getAllObjects(docIndex = this.selectedDocIndex) {
      if (docIndex < 0 || docIndex >= this.pdfDocuments.length) return []

      const doc = this.pdfDocuments[docIndex]
      const result = []

      doc.allObjects.forEach((pageObjects, pageIndex) => {
        const pageRef = this.getPageComponent(docIndex, pageIndex)
        if (!pageRef) return
        const measurement = this.getCachedMeasurement(docIndex, pageIndex, pageRef)
        const normalizedCanvasHeight = measurement.height
        const pageScale = this.scale || 1

        pageObjects.forEach(object => {
          result.push({
            ...object,
            pageIndex,
            pageNumber: pageIndex + 1,
            scale: pageScale,
            normalizedCoordinates: {
              llx: Math.round(object.x),
              lly: Math.round(normalizedCanvasHeight - object.y),
              ury: Math.round(normalizedCanvasHeight - object.y - object.height),
              width: Math.round(object.width),
              height: Math.round(object.height),
            },
          })
        })
      })

      return result
    },

    updateObject(docIndex, objectId, payload) {
      if (docIndex < 0 || docIndex >= this.pdfDocuments.length) return
      const doc = this.pdfDocuments[docIndex]

      const cacheKey = `${docIndex}-${objectId}`
      let currentPageIndex = this.objectIndexCache[cacheKey]

      if (currentPageIndex === undefined) {
        currentPageIndex = findObjectPageIndex(doc, objectId)
        if (currentPageIndex !== undefined) {
          this.objectIndexCache[cacheKey] = currentPageIndex
        }
      }

      if (currentPageIndex === undefined) return

      const targetObject = doc.allObjects[currentPageIndex]?.find(o => o.id === objectId)
      if (!targetObject) return

      if (payload._globalDrag && payload._mouseX !== undefined && payload._mouseY !== undefined) {
        const mouseX = payload._mouseX
        const mouseY = payload._mouseY

        const pageBoundsMap = this.getPageBoundsMap()
        if (!pageBoundsMap || Object.keys(pageBoundsMap).length === 0) {
          this.cachePageBounds()
        }

        const currentPageRect = this.getPageRect(docIndex, currentPageIndex)
        if (currentPageRect) {
          const pagesScale = this.getDisplayedPageScale(docIndex, currentPageIndex)
          const relX = (mouseX - currentPageRect.left - this.draggingElementShift.x) / pagesScale - (this.draggingInitialMouseOffset.x / pagesScale)
          const relY = (mouseY - currentPageRect.top - this.draggingElementShift.y) / pagesScale - (this.draggingInitialMouseOffset.y / pagesScale)

          this.updateObjectInPage(docIndex, currentPageIndex, objectId, { x: relX, y: relY })
        }
        return
      }

      if (payload.x !== undefined || payload.y !== undefined) {
        const newX = payload.x !== undefined ? payload.x : targetObject.x
        const newY = payload.y !== undefined ? payload.y : targetObject.y
        const objWidth = payload.width !== undefined ? payload.width : targetObject.width
        const objHeight = payload.height !== undefined ? payload.height : targetObject.height

        const { width: currentPageWidth, height: currentPageHeight } = this.getPageSize(docIndex, currentPageIndex)
        if (newX >= 0 && newY >= 0 &&
            newX + objWidth <= currentPageWidth &&
            newY + objHeight <= currentPageHeight) {
          this.updateObjectInPage(docIndex, currentPageIndex, objectId, payload)
          return
        }

        let bestPageIndex = currentPageIndex
        let maxVisibleArea = 0

        for (let pIndex = 0; pIndex < doc.pages.length; pIndex++) {
          const pageWidth = this.getPageWidth(docIndex, pIndex)
          const pageHeight = this.getPageHeight(docIndex, pIndex)

          const visibleArea = getVisibleArea(newX, newY, objWidth, objHeight, pageWidth, pageHeight)
          if (visibleArea > maxVisibleArea) {
            maxVisibleArea = visibleArea
            bestPageIndex = pIndex
          }
        }

        if (bestPageIndex !== currentPageIndex) {
          const { width: pageWidth, height: pageHeight } = this.getPageSize(docIndex, bestPageIndex)
          const { x: adjustedX, y: adjustedY } = clampPosition(newX, newY, objWidth, objHeight, pageWidth, pageHeight)

          this.removeObjectFromPage(docIndex, currentPageIndex, objectId)
          const updatedObject = {
            ...targetObject,
            ...payload,
            x: adjustedX,
            y: adjustedY,
          }
          doc.allObjects[bestPageIndex].push(updatedObject)
          this.objectIndexCache[`${docIndex}-${objectId}`] = bestPageIndex
          return
        }

        const { width: pageWidth, height: pageHeight } = this.getPageSize(docIndex, currentPageIndex)

        if (newX < 0 || newY < 0 ||
            newX + objWidth > pageWidth ||
            newY + objHeight > pageHeight) {
          return
        }
      }

      this.updateObjectInPage(docIndex, currentPageIndex, objectId, payload)
    },

    moveObjectToPage(docIndex, objectId, pageIndex, payload = {}) {
      if (!Number.isInteger(docIndex) || docIndex < 0 || docIndex >= this.pdfDocuments.length) return false
      const doc = this.pdfDocuments[docIndex]
      if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= doc.pages.length) return false
      const targetObjects = doc.allObjects[pageIndex]
      if (!targetObjects) return false

      const cacheKey = `${docIndex}-${objectId}`
      let currentPageIndex = this.objectIndexCache[cacheKey]
      if (currentPageIndex === undefined) {
        currentPageIndex = findObjectPageIndex(doc, objectId)
        if (currentPageIndex !== undefined) {
          this.objectIndexCache[cacheKey] = currentPageIndex
        }
      }
      if (currentPageIndex === undefined) return false

      const currentObjects = doc.allObjects[currentPageIndex]
      const objectIndex = currentObjects?.findIndex((object) => object.id === objectId) ?? -1
      if (!currentObjects || objectIndex === -1) return false

      const currentObject = currentObjects[objectIndex]
      const nextObject = {
        ...currentObject,
        ...payload,
        id: objectId,
      }
      const { width: pageWidth, height: pageHeight } = this.getPageSize(docIndex, pageIndex)
      if (
        ![nextObject.x, nextObject.y, nextObject.width, nextObject.height].every(Number.isFinite)
        || nextObject.width < 0
        || nextObject.height < 0
        || nextObject.x < 0
        || nextObject.y < 0
        || nextObject.x + nextObject.width > pageWidth
        || nextObject.y + nextObject.height > pageHeight
      ) {
        return false
      }

      if (currentPageIndex === pageIndex) {
        currentObjects.splice(objectIndex, 1, nextObject)
        return true
      }

      currentObjects.splice(objectIndex, 1)
      targetObjects.push(nextObject)
      this.objectIndexCache[cacheKey] = pageIndex
      return true
    },

    deleteObject(docIndex, objectId) {
      if (docIndex < 0 || docIndex >= this.pdfDocuments.length) return
      const doc = this.pdfDocuments[docIndex]
      let deletedObject = null
      let deletedPageIndex = -1

      doc.allObjects.some((objects, pageIndex) => {
        const objectIndex = objects.findIndex(object => object.id === objectId)
        if (objectIndex === -1) {
          return false
        }
        deletedObject = objects[objectIndex]
        deletedPageIndex = pageIndex
        objects.splice(objectIndex, 1)
        return true
      })
      delete this.objectIndexCache[`${docIndex}-${objectId}`]
      if (deletedObject) {
        this.$emit('pdf-elements:delete-object', {
          object: deletedObject,
          docIndex,
          pageIndex: deletedPageIndex,
        })
      }
    },
    duplicateObject(docIndex, objectId) {
      if (docIndex < 0 || docIndex >= this.pdfDocuments.length) return
      const doc = this.pdfDocuments[docIndex]

      const cacheKey = `${docIndex}-${objectId}`
      let pageIndex = this.objectIndexCache[cacheKey]

      if (pageIndex === undefined) {
        pageIndex = findObjectPageIndex(doc, objectId)
        if (pageIndex !== undefined) {
          this.objectIndexCache[cacheKey] = pageIndex
        }
      }

      if (pageIndex === undefined) return

      const sourceObject = doc.allObjects[pageIndex]?.find(o => o.id === objectId)
      if (!sourceObject) return

      const { width: pageWidth, height: pageHeight } = this.getPageSize(docIndex, pageIndex)
      const offset = 12
      const { x, y } = clampPosition(
        sourceObject.x + offset,
        sourceObject.y + offset,
        sourceObject.width,
        sourceObject.height,
        pageWidth,
        pageHeight,
      )

      let duplicatedSigner = sourceObject.signer
      if (duplicatedSigner?.element && Object.prototype.hasOwnProperty.call(duplicatedSigner.element, 'elementId')) {
        duplicatedSigner = {
          ...duplicatedSigner,
          element: { ...duplicatedSigner.element },
        }
        delete duplicatedSigner.element.elementId
      }

      const duplicatedObject = {
        ...sourceObject,
        id: this.generateObjectId(),
        x,
        y,
        signer: duplicatedSigner,
      }

      doc.allObjects[pageIndex].push(duplicatedObject)
      this.objectIndexCache[`${docIndex}-${duplicatedObject.id}`] = pageIndex

      this.$nextTick(() => {
        const refKey = `draggable${docIndex}-${pageIndex}-${duplicatedObject.id}`
        const draggableRefs = this.$refs[refKey]
        if (draggableRefs && Array.isArray(draggableRefs) && draggableRefs[0]) {
          draggableRefs[0].isSelected = true
        }
      })
    },

    checkAndMoveObjectPage(docIndex, objectId, mouseX, mouseY) {
      if (docIndex < 0 || docIndex >= this.pdfDocuments.length) return undefined
      const doc = this.pdfDocuments[docIndex]

      const cacheKey = `${docIndex}-${objectId}`
      let currentPageIndex = this.objectIndexCache[cacheKey]

      if (currentPageIndex === undefined) {
        currentPageIndex = findObjectPageIndex(doc, objectId)
        if (currentPageIndex !== undefined) {
          this.objectIndexCache[cacheKey] = currentPageIndex
        }
      }

      if (currentPageIndex === undefined) return undefined

      const targetObject = doc.allObjects[currentPageIndex]?.find(o => o.id === objectId)
      if (!targetObject) return currentPageIndex

      let targetPageIndex = currentPageIndex
      const pageBoundsList = this.getPageBoundsList()
      const pageBoundsMap = this.getPageBoundsMap()
      const boundsEntries = pageBoundsList.length ? pageBoundsList : Object.values(pageBoundsMap)
      for (let i = 0; i < boundsEntries.length; i++) {
        const { docIndex: rectDocIndex, pageIndex, rect } = boundsEntries[i]
        if (rectDocIndex === docIndex &&
            mouseX >= rect.left && mouseX <= rect.right &&
            mouseY >= rect.top && mouseY <= rect.bottom) {
          targetPageIndex = pageIndex
          break
        }
      }

      const targetPageRect = this.getPageRect(docIndex, targetPageIndex)
      if (!targetPageRect) return currentPageIndex

      const pagesScale = this.getDisplayedPageScale(docIndex, targetPageIndex)
      const relX = (mouseX - targetPageRect.left - this.draggingElementShift.x) / pagesScale - (this.draggingInitialMouseOffset.x / pagesScale)
      const relY = (mouseY - targetPageRect.top - this.draggingElementShift.y) / pagesScale - (this.draggingInitialMouseOffset.y / pagesScale)

      const { width: pageWidth, height: pageHeight } = this.getPageSize(docIndex, targetPageIndex)
      const { x: clampedX, y: clampedY } = clampPosition(
        relX,
        relY,
        targetObject.width,
        targetObject.height,
        pageWidth,
        pageHeight,
      )

      if (targetPageIndex !== currentPageIndex) {
        this.removeObjectFromPage(docIndex, currentPageIndex, objectId)
        doc.allObjects[targetPageIndex].push({
          ...targetObject,
          x: clampedX,
          y: clampedY,
        })
        this.objectIndexCache[cacheKey] = targetPageIndex
      } else if (clampedX !== targetObject.x || clampedY !== targetObject.y) {
        this.updateObjectInPage(docIndex, currentPageIndex, objectId, { x: clampedX, y: clampedY })
      }

      return targetPageIndex
    },

    onMeasure(e, docIndex, pageIndex) {
      if (docIndex < 0 || docIndex >= this.pdfDocuments.length) return
      this._pageMeasurementCache[`${docIndex}-${pageIndex}`] = null
      this._geometryReady[`${docIndex}-${pageIndex}`] = e?.scale ?? this.scale
      this.cachePageBoundsForPage(docIndex, pageIndex)
      this.scheduleCurrentPageUpdate()
      if (this.autoFitZoom) {
        this.scheduleAutoFitZoom()
      }
    },

    formatPageNumber(currentPage, totalPages) {
      return this.pageCountFormat
        .replace('{currentPage}', currentPage)
        .replace('{totalPages}', totalPages)
    },
    getPageWidth(docIndex, pageIndex) {
      const pageRef = this.getPageComponent(docIndex, pageIndex)
      if (!pageRef) return 0
      const measurement = this.getCachedMeasurement(docIndex, pageIndex, pageRef)
      return measurement.width
    },
    getPageHeight(docIndex, pageIndex) {
      const pageRef = this.getPageComponent(docIndex, pageIndex)
      if (!pageRef) return 0
      const measurement = this.getCachedMeasurement(docIndex, pageIndex, pageRef)
      return measurement.height
    },
    getPageSize(docIndex, pageIndex) {
      return {
        width: this.getPageWidth(docIndex, pageIndex),
        height: this.getPageHeight(docIndex, pageIndex),
      }
    },
    getCachedMeasurement(docIndex, pageIndex, pageRef) {
      const cacheKey = `${docIndex}-${pageIndex}`
      return getCachedMeasurement(this._pageMeasurementCache, cacheKey, pageRef, this.scale || 1)
    },
    calculateOptimalScale(maxPageWidth) {
      const containerWidth = this.$el?.clientWidth || 0
      if (!containerWidth || !maxPageWidth) return 1

      const sidebarWidth = (this.$refs.thumbnailsSidebar as HTMLElement | undefined)?.offsetWidth || 0
      const availableWidth = containerWidth - sidebarWidth - 40
      return Math.max(0.1, Math.min(2, availableWidth / maxPageWidth))
    },
    refitForSidebar() {
      // The sidebar changes the width available to the pages: recompute the auto-fit.
      this.$nextTick(() => {
        this.syncThumbnailSidebar()
        if (!this.autoFitZoom) return
        this.autoFitApplied = false
        this.scheduleAutoFitZoom()
      })
    },
    scheduleAutoFitZoom() {
      if (this.autoFitApplied) return
      if (this.zoomRafId) return
      this.zoomRafId = window.requestAnimationFrame(() => {
        this.zoomRafId = 0
        this.adjustZoomToFit()
      })
    },
    adjustZoomToFit(force = false) {
      if ((!this.autoFitZoom && !force) || this.autoFitApplied || !this.pdfDocuments.length) return

      const widths = this.pdfDocuments
        .flatMap(doc => doc.pageWidths || [])
        .filter(width => width > 0)

      let maxCanvasWidth
      if (widths.length) {
        maxCanvasWidth = Math.max(...widths)
      } else {
        if (this.autoFitZoom) {
          this.scheduleAutoFitZoom()
          return
        }
        const canvases = this.$el?.querySelectorAll('canvas') as NodeListOf<HTMLCanvasElement> | undefined
        if (!canvases?.length) return
        maxCanvasWidth = Math.max(...Array.from(canvases).map(canvas =>
          canvas.width / (this.scale || 1),
        ))
      }

      // Compare the scale that will really be applied: below the minimum zoom nothing changes.
      const optimalScale = this.clampZoomScale(this.calculateOptimalScale(maxCanvasWidth))
      this.autoFitApplied = true
      if (Math.abs(optimalScale - this.scale) > 0.01) {
        // A page the host navigated to must stay at the top when the fit changes the layout.
        const current = this.currentVisiblePage
        const pinned = current && this.isPageAtTop(current.docIndex, current.pageIndex) ? { ...current } : null
        this.commitZoom(optimalScale)
        // Never replace a request the host made in the meantime.
        if (pinned && !this.pendingNavigation) this.pendingNavigation = pinned
      }
    },
  },
})
</script>

<style scoped>
.pdf-elements-root {
  width: 100%;
  height: 100%;
  overflow-y: auto;
  overflow-x: auto;
  box-sizing: border-box;
  touch-action: pan-x pan-y;
  -webkit-overflow-scrolling: touch;
}
.pdf-elements-root--thumbnails {
  display: flex;
  align-items: flex-start;
}
.thumbnails-sidebar {
  position: sticky;
  left: 0;
  top: 0;
  z-index: 2;
  flex: 0 0 auto;
  max-height: 100vh;
  overflow-y: auto;
  background: #edf2f7;
}
.pdf-elements-root--thumbnails .pages-container {
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
}
.pages-container {
  width: 100%;
  padding: 20px 0 0 0;
  text-align: center;
  background: #f7fafc;
  overflow: visible;
}
.page-slot {
  margin: 0 auto;
}
.page-wrapper {
  display: inline-block;
  margin-bottom: 0;
}
.page-canvas {
  position: relative;
  box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1);
}
.shadow-outline {
  box-shadow: 0 0 0 3px rgb(66 153 225 / 50%);
}
.preview-element {
  position: absolute;
  opacity: 0.7;
  pointer-events: none;
}
.overlay {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: top left;
  width: 100%;
  height: 100%;
}
.page-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 20px 20px 20px;
  color: #4b5563;
  font-size: 14px;
}
</style>
