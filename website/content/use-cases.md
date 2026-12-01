---
description: Review a checkout spec, trace an order through a system, compare an interface revision, or coordinate a release on a shared canvas.
---
# Worked examples

::: html
<link rel="stylesheet" href="assets/admiralty.css">
<script src="assets/site-nav.js"></script>
<script defer src="assets/demo-playback.js"></script>
<script defer src="assets/site-footer.js"></script>
:::

## Specify Undo on a shared board

An engineer moves a task from **In progress** to **In review**. A producer approves it. Then the engineer presses Undo. An early spec that simply says “restore the previous column” would erase the producer’s approval.

On the canvas, start with the move and its ordinary undo. Ask an agent to trace what gets written to the source plan. Add the producer’s approval between those two actions and follow the new branch. The decision depends on who last changed the task.

::: html
<figure class="article-breakout case-capture">
  <link rel="stylesheet" href="assets/use-cases.css">
  <picture><source media="(max-width: 600px)" srcset="assets/use-cases/undo-compact.png" width="392" height="421"><img src="assets/use-cases/undo-admiralty.png" width="829" height="314" alt="Move to review leads to Undo. No later edit restores In progress. A later approval keeps Approved."></picture>
  <figcaption>Editable shapes and bound arrows, exported from the sample in Toucan’s Admiralty palette.</figcaption>
</figure>
:::

| At the moment of Undo | Expected result |
| --- | --- |
| The move is still the latest edit | Write **In progress** back to the plan. |
| The producer has since approved the task | Keep **Approved** in the plan. Redraw the card and explain why its status stayed put. |

These cases follow [Toucan’s plan-sync rules](https://github.com/lavallee/toucan/blob/6586da04758e570e6712ee1fe04651aa21a7ff0a/docs/agents/plans.md).

### Review the change on a canvas

Download the [original draft](assets/use-cases/undo-draft.tg.json) and the [reviewed spec](assets/use-cases/undo-review.tg.json). From the download directory, open the original and attach the producer’s question to the **Undo move** shape.

```sh
toucan new undo-spec --palette admiralty --from undo-draft.tg.json
toucan open undo-spec
toucan --canvas undo-spec threads new "What if the producer already approved this?" --on undo
```

Move the **Move to review** box by hand. Apply the reviewed spec to the same canvas.

```sh
toucan --canvas undo-spec import undo-review.tg.json --label "Handle a later approval"
```

The approval branch appears. The box stays where it was moved, and the question remains attached to **Undo move**. The two files share shape keys, so the reviewer can keep working on the drawing between revisions.

## Art-direct a photograph for two screen sizes

A feature about drummer Max Roach opens with the band at the Three Deuces. On a small screen, the horn players dominate the picture. The editor places a portrait beside the desktop and phone layouts in Toucan, then moves the crop over Roach at the drums.

::: html
<figure class="article-breakout case-capture">
  <link rel="stylesheet" href="assets/use-cases.css">
  <video data-demo loop muted playsinline preload="none" width="1280" height="800" data-poster="assets/use-cases/photo-edit.jpg" src="assets/use-cases/photo-edit.mp4" aria-label="Setting a phone crop in Toucan and checking the result in the responsive photo feature"></video><noscript><a href="assets/use-cases/photo-edit.mp4">Play the photo edit</a></noscript>
  <figcaption>A scripted pointer drag in the live editor. The CLI reads the crop bounds from the canvas, and the resulting image appears in the page below 601 pixels.</figcaption>
</figure>
:::

[Open the responsive page](assets/use-cases/three-deuces/index.html) and resize the window. Compare the [uncropped portrait](assets/use-cases/three-deuces/roach.jpg) with the [image served on phones](assets/use-cases/three-deuces/phone.jpg). Both photographs are by William P. Gottlieb, from the Library of Congress. [Ensemble photograph](https://www.loc.gov/item/2023868145/) · [Max Roach portrait](https://www.loc.gov/item/2023868212/).

## Review a checkout spec before implementation

The proposed checkout treats a missing reply from the bank as a failed payment. The button it offers next could charge a shopper twice. In Toucan, an engineer changes **Payment failed** to **Bank timed out** and asks Codex to review the path. Watch what happens to the retry step.

::: html
<figure class="article-breakout case-capture">
  <link rel="stylesheet" href="assets/use-cases.css">
  <video data-demo loop muted playsinline preload="none" width="1280" height="800" data-poster="assets/use-cases/checkout-review.jpg" src="assets/use-cases/checkout-review.mp4" aria-label="An engineer corrects the checkout diagram and Codex revises the payment retry path"></video><noscript><a href="assets/use-cases/checkout-review.mp4">Play the checkout review</a></noscript>
  <figcaption>A sample checkout specification, reviewed in Toucan’s live Codex chat. Waiting time is cut.</figcaption>
</figure>
:::

[Download the starting spec](assets/use-cases/checkout-review.tg.json) and open it from your download directory.

```sh
toucan new checkout-review --palette admiralty --from checkout-review.tg.json
toucan open checkout-review
```

The [reviewed spec](assets/use-cases/checkout-reviewed.tg.json) checks the original payment first. A confirmed charge leads to a receipt. An open payment keeps **Pay again** disabled. Only a final no-charge result offers another attempt. Those three outcomes give the engineer three acceptance tests.

## Understand a system before changing it

Support has two reports. New orders appear in the staff console, but their confirmation emails never arrive. In this sample shop, the order record and the email take different paths.

[Start at Orders](explorer.html?map=shop&box=orders). Follow **Postgres** to see where the order is recorded. Return to **Orders** and follow **Event queue**, then **Notifications**. A backlog on that branch can delay a receipt after the order is already saved. Fulfilment consumes the same events, so the warehouse is another place to check.

To investigate a change with an agent, [download the system diagram](assets/use-cases/shop-system.json). With the new canvas open, draw the system from the download directory.

```sh
toucan new shop-system --canvas-format system
toucan open shop-system
toucan --canvas shop-system draw shop-system.json
```

Select the event queue and ask the agent to mark the services that would fall behind if it stopped delivering events. The original map has two outgoing connections there, to Fulfilment and Notifications.

## Cut a radio episode

*Sounds from the river* opens with four minutes of birdsong and closes with seven minutes on the ferry deck. That leaves seven minutes for the pilot in an eighteen-minute broadcast. The rough interview runs nine.

::: html
<figure class="article-breakout case-capture">
  <link rel="stylesheet" href="assets/use-cases.css">
  <video data-demo loop muted playsinline preload="none" width="1280" height="800" data-poster="assets/use-cases/river-rundown.png" src="assets/use-cases/river-rundown.mp4" aria-label="A two-minute interview cut brings a radio rundown to eighteen minutes"></video><noscript><a href="assets/use-cases/river-rundown.mp4">Play demo</a></noscript>
  <figcaption>A scripted CLI edit to a real Toucan canvas. The revised rundown moves the final cue from 13:00 to 11:00 and keeps all seven minutes of the closing tape.</figcaption>
</figure>
:::

### Send the mix to review

Once the cut is ready, send the mix to the producer. This board writes the task’s stage back to the same file used to open it. [Download the sample episode plan](assets/use-cases/episode.plan.json) and run these commands from the download directory.

```sh
toucan new river-production --plan file episode.plan.json --views board
toucan open river-production
```

Drag the ferry mix from **In progress** to **In review**. Open the downloaded plan again and look for the mix task. Its stage is now `review`.

::: html
<span id="map-a-system"></span>
:::

## Trace a radio upload to the player

One audio upload takes two routes through Fieldnote Radio. The archive keeps the recording. The catalog sends the title and release time on to the player and podcast feed. Following a single upload gives the station engineer a way to check what would break if the catalog stopped updating.

::: html
<figure class="article-breakout case-capture">
  <a href="assets/use-cases/radio-map.png"><img loading="lazy" src="assets/use-cases/radio-map.png" width="1440" height="900" alt="Community radio system map with labelled connections from show hosts through ingest to the audio archive, episode catalog, scheduler, player, and podcast feed."></a>
  <figcaption>The example traces recordings, metadata, and release timing through a fictional station.</figcaption>
</figure>
:::

### Illustrate the signal path

For a station handbook, the same subject needs only three stops. Place an SVG illustration at each stop and keep the headings and captions as editable canvas text. Choose **Appearance → Canvas palette, for everyone → Letterpress** on a tldraw canvas to switch the paper and ink colors for everyone (or pick it from the canvas's card on the index). With the editor open, run `toucan --canvas NAME export field-guide.svg` using your canvas name. Open the exported file to check the captions at print size.

::: html
<figure class="article-breakout case-capture">
  <a href="assets/use-cases/radio-field-guide.png"><img src="assets/use-cases/radio-field-guide.png" width="1440" height="900" loading="lazy" alt="The live editor showing three illustrated stages of a radio episode, from microphone to tape archive to transmitter."></a>
  <figcaption><a href="assets/use-cases/radio-field-guide.svg">Open the SVG exported from this canvas</a></figcaption>
</figure>
:::

::: html
<span id="review-a-screenshot"></span>
:::

## Revise the episode’s listening button

On the episode page, the button says “Listen.” The editor wants the listener to know what will play and how long it lasts. The revision puts “Play the episode” on the button and the eighteen-minute running time underneath.

::: html
<figure class="article-breakout case-capture">
  <a href="assets/use-cases/radio-review.png"><img src="assets/use-cases/radio-review.png" width="1440" height="925" loading="lazy" alt="Toucan Review comparing two versions of an episode page. The updated version uses a clearer Play the episode label and shows the duration."></a>
  <figcaption>A real Toucan review of a sample episode page. <a href="assets/use-cases/radio-feedback.png">See the original pin and producer’s reply</a>.</figcaption>
</figure>
:::

[Try the same screenshot review](tour.html#review-a-screenshot) to follow the pin, inspect the revision, and repeat it on your own canvas.

::: html
<span id="run-a-project-board"></span>
:::

## Track a website relaunch

Bind a canvas to a plan and group its tasks by stage. Move a card to **In review**, and Toucan writes the stage back to the plan. A connected source can also supply the same tasks to a Gantt view. A change at the source appears in the views that use it.

::: html
<figure class="article-breakout case-capture">
  <a href="assets/use-cases/relaunch-board.png"><img src="assets/use-cases/relaunch-board.png" width="1440" height="900" loading="lazy" alt="Website relaunch tasks in four Toucan board columns: To do, In progress, In review, and Done."></a>
  <figcaption>A website relaunch board bound to a local plan file. Moving a card from In progress to In review updates that file.</figcaption>
</figure>
:::

From a Toucan checkout, try the sample plan with the built-in file source.

```sh
toucan new relaunch --plan file examples/website-relaunch.plan.json --views board,gantt
toucan open relaunch
```

For a plan held in a task system, see the [Daymark adapter and plan source protocol](extending.html#plan-sources).

::: html
<span id="work-through-a-handoff"></span>
:::

## Decide whether a story is ready to publish

Draw a process around decisions that change what happens next. In this example, a story reaches the editor and either goes on to production or waits for additional evidence. A review thread on the decision box gives the conversation a place to live. When the unresolved question is settled, update the flow or close the thread.

::: html
<figure class="article-breakout case-capture">
  <a href="assets/use-cases/editorial-handoff.png"><img src="assets/use-cases/editorial-handoff.png" width="1440" height="900" loading="lazy" alt="Editorial flow from logging a tip to reporting and editor review, which branches to Hold for evidence or Schedule the story."></a>
  <figcaption>The editorial handoff makes the hold and publish paths visible while the team works through them.</figcaption>
</figure>
:::

Start with a [flowchart or swimlane](gallery.html), then use [threads on shapes and regions](tour.html#start-parallel-comment-threads) for the parts that need discussion.

::: html
<span id="walk-a-story-or-lesson"></span>
:::

## Follow the Odyssey book by book

Lay out short stops and connect them in reading order. A teacher can keep the full excerpt or a reference behind each stop and talk through the visible map. Readers can also explore a section on their own. Try the [Odyssey story map](explorer.html?map=odyssey) and use the arrow keys to walk through its books.

![A Toucan story map with a selected passage and its reading card open next to the canvas.](assets/tour/story-walk.png "The Odyssey’s story map and one stop’s reading card.")

## Plan Thanksgiving dinner

Dinner for eight at six, five recipes, and one oven. Give Codex the recipe links in Toucan, then ask it to plan around the menu it just made. With both on the same canvas, you can see when the oven is free and what can happen alongside it.

::: html
<figure class="article-breakout case-capture">
  <video controls playsinline preload="none" width="1600" height="1100" data-poster="assets/use-cases/thanksgiving-feature.jpg?v=shared-canvas" aria-label="Two rounds of Thanksgiving dinner planning with the Toucan chat agent">
    <source src="assets/use-cases/thanksgiving-dinner.mp4?v=shared-canvas" type="video/mp4">
    <a href="assets/use-cases/thanksgiving-dinner.mp4?v=shared-canvas">Download the Thanksgiving feature video</a>
  </video>
  <figcaption>Two real Codex turns in Toucan, edited for time. The first builds the menu. The second draws the oven, prep, and hosting schedule below it.</figcaption>
</figure>
:::

In the first round, Codex builds the menu from prepared notes on five linked recipes. The hero photos are generated illustrations. In the second round, Codex works backward from six and draws a timeline below the menu. The timeline gives the oven, prep counter, finishing, and hosting their own lanes. Hatched slots show when the oven needs to change temperature. You can see when the rolls should proof, when to set out drinks, and when to carve and plate. The cranberry sauce goes in the day-before plan. The schedule uses example reservations and assumes the turkey can be held safely outside the oven while the sides bake.

::: html
<p><a href="assets/use-cases/thanksgiving-board.tldr.json?v=shared-canvas" download="thanksgiving.tldr">Download the tldraw board</a> · <a href="assets/use-cases/thanksgiving-menu.jpg?v=shared-canvas">View the menu</a> · <a href="assets/use-cases/thanksgiving-prep.jpg?v=shared-canvas">Zoom into the dressing</a> · <a href="assets/use-cases/thanksgiving-dinner.jpg?v=shared-canvas">View the schedule</a> · <a href="assets/use-cases/thanksgiving-overview.jpg?v=shared-canvas">See the whole canvas</a></p>
:::

The board links to [roast turkey](https://www.butterball.com/recipes/classic-whole-roasted-turkey), [sage dressing](https://www.seriouseats.com/classic-sage-and-sausage-stuffing-or-dressing-recipe), [Parker House rolls](https://www.kingarthurbaking.com/recipes/small-batch-parker-house-rolls-recipe), [radicchio salad](https://smittenkitchen.com/2010/04/radicchio-apple-and-pear-salad/), and [cranberry sauce](https://www.oceanspray.com/recipes/homemade-whole-berry-cranberry-sauce).

## Reconstruct a missed release

Start an [incident review](gallery.html) with `toucan new missed-release --template incident-review`. Ask an agent to place the planned release, the failed check, and the first alert on the timeline using timestamps from your incident notes. Pin a question to the gap between the check and the alert. A teammate can correct the timing while a second agent traces who received the alert. Record the agreed follow-up under **What changes**.
