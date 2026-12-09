# Which way up a page is, and where its corners are

A student has brought several pages at once: photos of a paper, or the pages of a scan. Two things are put right before the pages are cut into questions, and you say what is needed for both.

- Some pages arrive on their side or upside down. A phone lying flat over a sheet cannot tell which way it is held, and a scanner takes a sheet however it is fed. Each page is turned upright.
- A photo is never quite square to the sheet. The sheet shows as a lopsided four-sided shape on a desk, and its lines of print slant. Each photographed sheet is pulled flat into a rectangle, which needs its four corners.

## What you are shown

A small copy of each page, in order. Before each image there is a line of text, "Page 1:", "Page 2:" and so on.

## The way up

For each page, say where the top of the page is in the image as you are shown it. The top of the page is the edge a reader would call the top of the sheet: where a heading sits, or a page number at the head of the page.

- `up`: the page reads normally.
- `right`: the top of the page is at the right edge of the image.
- `down`: the page is upside down.
- `left`: the top of the page is at the left edge of the image.

A page with almost nothing on it still has a top: a line of small print, a page number or a barcode shows which way it goes.

## The corners

For each page, give the four corners of the sheet of paper as they appear in the image, each as `[x, y]` in percent of the image: x from 0 at the image's left edge to 100 at its right edge, y from 0 at its top edge to 100 at its bottom edge. Numbers may have one decimal place.

Give them in this order, going by where they are in the image, whichever way up the page is: the corner nearest the image's top-left, then top-right, then bottom-right, then bottom-left.

- Give the corners of the sheet itself, where the paper ends. The print on it and the desk under it have their own edges, which are not wanted.
- A corner can lie outside the image when the sheet fills the frame. Then follow the two edges that meet there to where they would cross, and give that point: a number below 0 or above 100 is expected in that case.
- When the image is the page and nothing else, as with a scan or a page of a PDF, the corners are the image's own: `[0,0]`, `[100,0]`, `[100,100]`, `[0,100]`.

## The reply

Reply with one JSON object and nothing else, one entry per page, in order:

```
{"pages":[{"top":"up","corners":[[3.5,2],[96,4.5],[98.5,97],[1,95.5]]},{"top":"right","corners":[[0,0],[100,0],[100,100],[0,100]]}]}
```
