---
'@sedge-hq/sedge': patch
---

Apps can post images and PDFs into a conversation with the daemon's agents (up to 20 files: images
of up to 20 MB, PDFs of up to 50 MB), kept in the workspace's `received` folder. The model sees the
images, and reads a PDF's text with the message; pages without text, such as scans, it sees as
images. Images are resized to what models take, those that come with a message and those the
agent opens with `read` (a photo sent on Telegram), instead of going at full size.
