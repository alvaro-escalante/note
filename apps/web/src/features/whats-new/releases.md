# What's new

<!--
Release notes shown in the app's "What's new" window, newest first.

Write the changes for the coming release under "## Next": one short headline
line, then one "- " bullet per change, in plain words. The release script
(pnpm desktop:release:*) renames "## Next" to "## Note <version> · <date>"
with today's date, and starts an empty "## Next" above it. The app never
shows "Next".

Write the Spanish version under "## Next" in releases.es.md too: apps set
to Spanish show that one, and it is stamped the same way.

Each device shows the newest release once, the first time it opens after
updating. Settings > What's new opens it again.
-->

## Next

## Note 2.4.0 · 2026-12-20

All Lists, friendlier empty states, roomier notes and a rule shortcut

- All Lists in the sidebar, under All Notes, shows every list from every folder.
- More breathing room in notes: wider gaps between paragraphs, list items and headings.
- Quotes are a filled panel with a bar in your note accent colour.
- Add a rule (divider line) with Cmd+R in the Mac app, or Option+Cmd+R on the web.
- A heading's row folds its section on a double click; a single click only places the cursor, and the chevron still folds with one click.
- Empty notes, lists and Recently Deleted show a friendlier message, with a button to start one.
- Settings in the Mac app: Updates now sits right under What's new.
- Cmd+R no longer reloads the Mac app.

## Note 2.3.0 · 2026-12-20

More ways to work with locked notes, images and the toolbar

- Unlocking one locked note opens all of them, until you open a note that is not locked
- On desktop and web the three dots menu moves next to Back and Forward, and Attachments takes its old spot
- The cursor can no longer end up after a heading's chevron
- Restoring a note from Recently Deleted opens it in its own folder
- Cmd/Ctrl+L locks the open note, and the toolbar gets a padlock next to Copy and a bin next to the pencil
- New Copyable item format: select text and it becomes a code-style chip with a copy button
- The checklist button expands on hover to bullets, numbers, dashes and a table, and remembers your last pick
- Cmd+C on a selected image copies the image; dragging an image onto another note copies it there and opens it; dropped images go to the bottom of the note
- Copyable item is also in the right-click menu, and Title lines fold their text like headings

## Note 2.2.0 · 2026-12-18

New notes start in the tag you are in, and choosing a server looks better

- A note made while viewing a tag now starts with that tag
- You stay in the tag view instead of jumping to All Notes
- The server on the sign-in screen is now a small pill with a Change button
- Editing it uses a proper field with side-by-side Cancel and Save buttons

## Note 2.1.0 · 2026-12-17

Code blocks understand MDX and colour values by type

- Code blocks now support MDX, and recognise MDX and Markdown on their own.
- Front matter and code fenced inside Markdown are coloured.
- In YAML, strings, numbers and booleans each have their own colour.

## Note 2.0.2 · 2026-12-15

Better lists and tags, and pills you can click

- Click a folder or tag pill on a note to go to that folder or tag.
- Deleting a tag now asks in the middle of the window, with a red Delete button, and says that no notes will be deleted.
- Add tag puts the cursor in its field, and Enter creates the tag or adds the one with that name. A note's tags use the full width of the menu.
- In a list, + adds an item even while you're typing one.
- Backspace on an empty list item deletes it and moves the cursor to the end of the item above.
- Completed list items show the last one you ticked at the top.

## Note 2.0.1 · 2026-12-14

Fixes for folded headings, spelling suggestions, Back and Forward, and images

- Enter at the end of a folded heading starts a new line after its hidden section again, even after the note changed on another device. Before, it could split a line inside the section.
- Spelling suggestions put the note's own language first more reliably: the dictionaries now tell which language most of its words are in, so a note in English lists English suggestions first even without common words like "the".
- Back and Forward skip the note that opens by itself when you pick a folder. Go from note A to a folder, click note C there, and Back returns to A. A click on that first note counts as a visit.
- An image shows an accent border while you point at its resize grip and while you drag it, so you can see what you're resizing.
- Clicking an image to see it large shows its name underneath, on the left, in small white letters.

## Note 2.0.0 · 2026-12-14

A light theme, blue by default, a new update window on the Mac, and quicker deletes

- Settings > Appearance: pick Light, Dark or System (follows your Mac or phone). It's System unless you change it, and the choice reaches all your devices. In the light theme the text cursor is dark like the text.
- Deleting an empty section or folder happens straight away, without asking.
- Blue is the new default accent colour. A colour you picked before stays. To go back to gold, pick the gold swatch in Settings > Accent colour.
- Updates on the Mac open in a new window with what's new, a progress bar while it downloads, and Install & Restart.
- Settings > Updates: choose Ask me first (a notification tells you a new version is out) or Install updates automatically (it downloads in the background and installs when you quit Note).

## Note 1.9.4 · 2026-12-13

Choose your server on Android

- The Android sign-in screen shows which server the app uses, with Change… to point it at another one, like the Mac app.
- A new install no longer starts on a built-in server: the sign-in screen asks which server to use.
- The Mac app updates itself: it checks for a new version every hour and shows Install & Restart when one is ready. Note > Check for Updates… and Settings > About check right away.
- The Mac app no longer asks for your Mac password after an update. It keeps your sign-in in its own folder instead of the Keychain. After this update, sign in once more.
- In the delete dialog, Delete Immediately is now a black button like Cancel and Delete.
- Deleting a section or folder opens the same dialog as deleting a note. Keep folders (or Keep notes) deletes only the section or folder, as before. Delete notes inside (or Delete all notes) deletes its folders too, and their notes move to Recently Deleted, where you can restore them.

## Note 1.9.3 · 2026-12-12

Tidier folders and a header that stays put

- Picking a folder while Lists is showing switches back to Notes. On the computer its first note opens; on the phone you stay on the folder's notes.
- The folder name and the Notes | Lists switch stay at the top of the notes column as you scroll. On the phone the search slides up under them.
- On the phone, the ... menu has Delete while a note is open. It asks first, then takes you back to the notes.
- Clicking a section's name in the sidebar opens or closes its folders instead of showing its notes.
- The selected folder's highlight now reaches both edges of the sidebar, in a lighter colour.
- Switching between notes is faster.
- The What's new window's close button works wherever you click it.
- The arrow that folds a heading's section is a little bigger.
- Images no longer show a move button: drag the image itself to move it.

## Note 1.9.1 · 2026-12-10

Smoother going back, and better previews on the phone

- Back and Forward now also return to lists, and put the notes column back as it was: the same folder, Notes or Lists, with the item selected.
- Tap the Attachments icon again to close Attachments and go back to where you were.
- Spelling suggestions show the note's main language first.
- On the phone, an Undo button sits next to the ... menu while you edit a note.
- On the phone, tapping an image preview no longer closes it. Pinch to zoom, drag to look around, double tap to zoom in or out, and tap outside the image to close.
- In Attachments, tap an image's thumbnail to see it full size right there.
- Only -> turns into an arrow; --> stays as you typed it.
- Click or tap anywhere on a heading's row, away from its text, to fold or unfold its section.
- In a table, Backspace in an empty row removes the row.

## Note 1.9.0 · 2026-12-10

Better images and tables, and text that fits your screen

- Text size now scales the whole app on a computer, from 14 to 17 px. Each screen remembers its own size.
- Text is sharper on 1080p screens, and list titles are a little smaller there.
- Click an image to see it full size. Drag it to move it anywhere in the note.
- Images show at their own size, at most half the window tall and half the note wide.
- Click below an image, or below the last line, to start typing there.
- Back and Forward arrows (Cmd+[ and Cmd+]) return to the notes you had open.
- Typing -> makes an arrow ➔.
- Pick a new table's size on a grid from Aa > Table.
- Right-click a table to add or remove rows and columns, or fit the columns to their content.
- Drag a column's edge to resize it.
- In a table, Cmd+Enter adds a row below and Option+Enter adds a column to the right.
- Tables have rounded corners like code blocks, with column lines in the headings.
- Arrow keys now move in and out of code blocks.
- Backspace below a code block no longer pulls the next line into the code.

## Note 1.8.4 · 2026-12-08

Tidier code blocks and tables

- Code blocks have a Delete button next to Copy, and a firmer bottom edge.
- Leaving focus mode brings back the panels you had open before it.
- Table headings line up on the left, like the rest of the table.

## Note 1.8.3 · 2026-12-08

Softer note titles

- Note titles in the list are lighter and easier on the eye.
- With Anthropic Sans, note text looks like Claude's chat app.
- Settings has a Text size option for notes: 15, 16 or 17 px.
- Backspace at the start of a code block selects its code, so you can delete it

## Note 1.8.2 · 2026-12-08

Put your notes and lists in your own order

- Drag a note or list to put it where you want. On the phone, hold it, then drag
- Editing a note, or making a new one, puts it at the top
- Pinned notes and lists stay in their own section and can be reordered there

## Note 1.8.0 · 2026-12-07

Tidier folders, Small headings and smarter code blocks

- A "What's new" window shows what changed after each update. Settings > What's new opens it again
- Folders show their cover left of the name, with New note at the right of the header
- An Attachments button in the top bar; opening a note from it shows the note in its folder
- Small heading in the Aa menu, with Cmd+4 in the Mac app. The Aa menu now shows its shortcuts
- Code blocks guess their language as you paste or type; picking Plain text keeps it plain
- Code copied from a code block pastes as a code block
- The code block button turns only the current line into code
- Slim scrollbars that show only while you scroll
- A bigger delete dialog with Delete Immediately for notes and lists
- Collapsed sections take no space at all

## Note 1.7.6 · 2026-12-07

Collapsed headings stay collapsed

- Collapsed headings are remembered for each note
- Backspace never reaches into a collapsed section
- The Mac app keeps native scrollbars, with no gap beside the note list
- Two headings in a row no longer sit too far apart

## Note 1.7.5 · 2026-12-07

New padlock, pin and Read only icons

- Solid padlock, pin and Read only pencil icons
- A locked note's padlock in the list opens while its text shows
- The toolbar shows an open padlock to lock the note again
- Phone screens slide only sideways

## Note 1.7.4 · 2026-12-07

Apple Notes import, and tidier lists

- Import Apple Notes Markdown exports from Settings
- Tags can be deleted from the sidebar
- A new note or list left empty is deleted when you leave it
- Switching to Lists opens the most recent list, or a new one
- Note menu toggles stay open and show their state
- Phone screens slide in from the right and back from the left
- Copy code works in the desktop app

## Note 1.7.3 · 2026-12-07

Copy Note fix

- Copy Note works in the desktop app and on Android
