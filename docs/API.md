<!--
SPDX-FileCopyrightText: 2026 LibreCode coop and contributors
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# PDF Elements API

For the logical field / visual widget data model (plain serializable types, relationships and overlay coexistence), see [Form field and widget model](./FORM_MODEL.md).

For generic form-field editing on top of that model (create/place/select/update, multi-widget fields, overlay sync), see [Form field editing](./FORM_EDITING.md).

## Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `width` | String | `'100%'` | Container width |
| `height` | String | `'100%'` | Container height |
| `initFiles` | Array | `[]` | PDF files to load |
| `initFileNames` | Array | `[]` | Names for the PDF files |
| `initialScale` | Number | `1` | Initial zoom scale |
| `showPageFooter` | Boolean | `true` | Show page footer with document name and page number |
| `hideSelectionUI` | Boolean | `false` | Hide selection handles and actions UI |
| `showSelectionHandles` | Boolean | `true` | Show resize/move handles on selected elements |
| `showElementActions` | Boolean | `true` | Show action buttons on selected elements |
| `readOnly` | Boolean | `false` | Disable drag, resize, and actions for elements |
| `ignoreClickOutsideSelectors` | Array | `[]` | CSS selectors that keep the selection active when clicking outside the element |
| `pageCountFormat` | String | `'{currentPage} of {totalPages}'` | Format string for page counter |
| `autoFitZoom` | Boolean | `false` | Automatically adjust zoom to fit viewport on window resize |
| `showThumbnails` | Boolean | `false` | Show a sticky thumbnail sidebar on the left; clicking a thumbnail calls `goToPage` and the current page is highlighted |
| `thumbnailWidth` | Number | `120` | Thumbnail width in pixels |
| `pdfjsOptions` | Object | `{}` | Options passed to PDF.js `getDocument` |

## PDF.js options

`pdfjsOptions` is forwarded to PDF.js `getDocument(...)`.

```vue
<PDFElements
  :pdfjs-options="{
    disableFontFace: true,
    disableRange: true,
    disableStream: true,
  }"
/>
```

## Events

- `pdf-elements:end-init` - Emitted when PDF is loaded.
- `pdf-elements:adding-ended` - Emitted when interactive placement ends. Payload: `{ reason: 'placed', object, docIndex, pageIndex }` on success or `{ reason: 'cancelled' }` when placement is cancelled.
- `pdf-elements:page-change` - Emitted when the current page changes: on scroll, zoom, container resize, once page layout is known after load, and on `goToPage`. The current page is the one with the highest visible percentage (horizontal clipping included); it is kept while it stays fully visible. Payload: `{ docIndex, pageIndex }` (zero-based).

## Exposed methods

- `startAddingElement(templateObject)` - Starts interactive placement mode.
- `goToPage(pageIndex, docIndex = 0)` - Scrolls the page to the top of the viewer (the viewer itself, its nearest scrollable ancestor, or the window) and makes it the current page. Zero-based indices. Returns `false` only for pages that do not exist. When the page layout is not known yet (right after load) the request is kept and runs as soon as it is, the latest request winning; page dimensions come from the PDF.js viewport, so it does not wait for canvas rendering.
- `getCurrentPage()` - Returns `{ docIndex, pageIndex }` for the current page (see `pdf-elements:page-change`), or `null` while no page layout is known yet.
- `cancelAdding()` - Cancels the current placement session and emits `pdf-elements:adding-ended` with `{ reason: 'cancelled' }` when a session was active.
- `addObjectToPage(object, pageIndex?, docIndex?)` - Places an overlay object programmatically.
- `getAllObjects(docIndex?)` - Returns overlay objects for a document.
- `updateObject(docIndex, objectId, payload)` - Updates overlay geometry or properties.
- `moveObjectToPage(docIndex, objectId, pageIndex, payload?)` - Moves an object between pages without emitting `pdf-elements:delete-object`.
- `deleteObject(docIndex, objectId)` / `duplicateObject(docIndex, objectId)` - Overlay lifecycle helpers.

Form-field editing is not stored inside the Vue component. Use `createFormEditor({ overlay })` from the package entry and pass these methods through a `FormEditorOverlayAdapter`. See [Form field editing](./FORM_EDITING.md).

## Slots

- `element-{type}` - Custom element rendering, for example `element-signature`.
- `custom` - Fallback for elements without a specific type slot.
- `actions` - Custom action buttons.

### `actions` slot props

The `actions` slot receives:

- `object`
- `onDelete`
- `onDuplicate`
- `toolbarClass` (`pdf-elements-actions-toolbar`)
- `actionClass` (`pdf-elements-action-btn`)
- `actionAttrs` (`{ 'data-pdf-elements-action': 'true' }`)

These hooks allow host applications to style third-party button components consistently without depending on internal scoped selectors.

```vue
<template #actions="slotProps">
  <NcButton
    :class="slotProps.actionClass"
    v-bind="slotProps.actionAttrs"
    type="button"
    variant="tertiary"
    @click.stop="slotProps.onDuplicate"
  >
    Duplicate
  </NcButton>
</template>
```

## Theme variables

Action toolbar and action buttons can be themed via CSS variables and follow host theme tokens by default.

| Variable | Description |
|---|---|
| `--pdf-elements-toolbar-gap` | Toolbar button gap |
| `--pdf-elements-toolbar-padding` | Toolbar padding |
| `--pdf-elements-toolbar-background` | Toolbar background color |
| `--pdf-elements-toolbar-color` | Toolbar text/icon color |
| `--pdf-elements-toolbar-border-color` | Toolbar border color |
| `--pdf-elements-toolbar-border-radius` | Toolbar border radius |
| `--pdf-elements-toolbar-shadow` | Toolbar shadow |
| `--pdf-elements-action-btn-border` | Action button border |
| `--pdf-elements-action-btn-background` | Action button background |
| `--pdf-elements-action-btn-color` | Action button text/icon color |
| `--pdf-elements-action-btn-padding` | Action button padding |
| `--pdf-elements-action-btn-radius` | Action button border radius |
| `--pdf-elements-action-btn-min-height` | Action button min height |
| `--pdf-elements-action-btn-min-width` | Action button min width |
| `--pdf-elements-action-btn-shadow` | Action button shadow |
| `--pdf-elements-action-btn-hover-background` | Action button hover background |
