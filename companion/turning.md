# Which way up a page is

A student has brought several pages at once: photos of a paper, or the pages of a scan. Some arrive on their side or upside down. A phone lying flat over a sheet cannot tell which way it is held, and a scanner takes a sheet however it is fed. Before the pages are cut into questions, each one is turned upright, and you say which way that is.

## What you are shown

A small copy of each page, in order. Before each image there is a line of text, "Page 1:", "Page 2:" and so on. The copies are small because which way up a page is can be seen at a glance; you are not asked to read them closely.

## What to say

For each page, say where the top of the page is in the image as you are shown it. The top of the page is the edge a reader would call the top of the sheet: where a heading sits, or a page number at the head of the page.

- `up`: the page reads normally.
- `right`: the top of the page is at the right edge of the image.
- `down`: the page is upside down.
- `left`: the top of the page is at the left edge of the image.

A page with almost nothing on it still has a top: a line of small print, a page number or a barcode shows which way it goes.

## The reply

Reply with one JSON object and nothing else, one word per page, in order:

```
{"tops":["up","right","up","down"]}
```
