# Diagram templates

::: html
<link rel="stylesheet" href="assets/admiralty.css">
<script src="assets/site-nav.js"></script>
<script defer src="assets/site-footer.js"></script>
:::

Choose a starting layout for your own canvas. Each preview includes the command to create an editable copy. [Compare canvas palettes](tour.html#choose-a-canvas-palette) on one diagram.

::: html
<nav class="template-picks" aria-label="Choose a diagram by task">
<a href="#sequence-diagram"><img src="assets/gallery/sequence-preview.webp" alt=""><strong>Trace a request</strong></a>
<a href="#swimlane-process"><img src="assets/gallery/swimlane-preview.webp" alt=""><strong>Find a handoff</strong></a>
<a href="#decision-log"><img src="assets/gallery/decision-log-preview.webp" alt=""><strong>Record a decision</strong></a>
</nav>
:::

Start a canvas with any template below, or use **Add** in the editor to place one beside existing work. To give an agent the layout and example data, run `toucan templates show ID`.

## Starters

A **starter** is a whole canvas on one subject, made of several blocks laid out under their own headings. Start one the same way: `toucan new NAME --template ID`.

- **System design** (`system-design`): One system from four sides: its parts, a key request through it, its data, and the decisions behind it. It has: The parts, Checkout, step by step, The data, Decisions.
- **Incident review** (`incident-review`): What happened, why, and what changes: a blameless review on one page. It has: What happened, Why, What changes.
- **Product strategy** (`product-strategy`): Where a product is going: the goal, the bets, the plan and the risks. It has: The goal, The bets, The plan, The risks.
- **Project kickoff** (`project-kickoff`): Starting a project together: what it is for, who does what, the plan and who to keep close. It has: What it is for, Who does what, The plan, Who to keep close.
- **Research plan** (`research-plan`): A question worth answering: what to ask, where to look, and what has turned up. It has: What we want to know, Where to look, What has turned up.
- **Team retrospective** (`team-retro`): A retrospective that goes past the sticky notes: what happened, why the big one happened, and what to try. It has: How it went, Why the tests were flaky, What we will try.

## Processes

What happens, in what order, and who does it.

### Flowchart

A process with decisions: how something gets done, and what happens when it goes wrong.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/flowchart.png" width="562" height="1400" alt="The Flowchart template, as drawn"></figure>
:::

`toucan new NAME --template flowchart`

### Swimlane process

A process across several people or teams, so handoffs show.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/swimlane.png" width="1400" height="811" alt="The Swimlane process template, as drawn"></figure>
:::

`toucan new NAME --template swimlane`

### Sequence diagram

Who says what to whom, in order: protocols and integrations.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/sequence.png" width="1154" height="1094" alt="The Sequence diagram template, as drawn"></figure>
:::

`toucan new NAME --template sequence`

### State machine

The states something moves through, and what moves it.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/state-machine.png" width="1400" height="263" alt="The State machine template, as drawn"></figure>
:::

`toucan new NAME --template state-machine`

### Build pipeline

Stages with dependencies: builds, data pipelines, project plans.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/pipeline.png" width="1400" height="404" alt="The Build pipeline template, as drawn"></figure>
:::

`toucan new NAME --template pipeline`

### Funnel

Stages that narrow, and where people drop out.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/funnel.png" width="784" height="800" alt="The Funnel template, as drawn"></figure>
:::

`toucan new NAME --template funnel`

### Cycle

A loop that repeats: plan, do, check, act.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/cycle.png" width="884" height="634" alt="The Cycle template, as drawn"></figure>
:::

`toucan new NAME --template cycle`

### SIPOC

A process at a glance: suppliers, inputs, steps, outputs and customers.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/sipoc.png" width="1400" height="408" alt="The SIPOC template, as drawn"></figure>
:::

`toucan new NAME --template sipoc`

## Structures

What belongs under what.

### Org chart

Who reports to whom.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/org-chart.png" width="1400" height="531" alt="The Org chart template, as drawn"></figure>
:::

`toucan new NAME --template org-chart`

### Decision tree

Choosing between outcomes, one question at a time.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/decision-tree.png" width="914" height="584" alt="The Decision tree template, as drawn"></figure>
:::

`toucan new NAME --template decision-tree`

### Mind map

Getting ideas out and grouping them, around one central topic.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/mind-map.png" width="1400" height="844" alt="The Mind map template, as drawn"></figure>
:::

`toucan new NAME --template mind-map`

### Goals and key results

An objective, the results that show it was met, and the work to get there.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/okr-tree.png" width="1084" height="604" alt="The Goals and key results template, as drawn"></figure>
:::

`toucan new NAME --template okr-tree`

## Systems

Named parts and the real connections between them.

### Layered architecture

How a system is layered, and what talks to what.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/architecture.png" width="1044" height="884" alt="The Layered architecture template, as drawn"></figure>
:::

`toucan new NAME --template architecture`

### Service map

Services and their dependencies, grouped by boundary.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/services.png" width="1400" height="350" alt="The Service map template, as drawn"></figure>
:::

`toucan new NAME --template services`

### Systems map

Many named parts in a few systems: what there is, what state each part is in, who owns it, and what feeds what.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/systems-map.png" width="1400" height="627" alt="The Systems map template, as drawn"></figure>
:::

`toucan new NAME --template systems-map`

### Network topology

How machines and networks connect.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/network.png" width="1194" height="724" alt="The Network topology template, as drawn"></figure>
:::

`toucan new NAME --template network`

### Entity relationships

A data model: what is stored, and how it relates.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/er-diagram.png" width="1400" height="267" alt="The Entity relationships template, as drawn"></figure>
:::

`toucan new NAME --template er-diagram`

## Time

Where position means a date.

### Roadmap

What happens when, by team or workstream.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/roadmap.png" width="1048" height="854" alt="The Roadmap template, as drawn"></figure>
:::

`toucan new NAME --template roadmap`

### Timeline

Events in order: a history, an incident, a project.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/timeline.png" width="1154" height="484" alt="The Timeline template, as drawn"></figure>
:::

`toucan new NAME --template timeline`

## Work

Tasks, people and experiences.

### Kanban board

Work by status.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/kanban.png" width="1304" height="594" alt="The Kanban board template, as drawn"></figure>
:::

`toucan new NAME --template kanban`

### Customer journey

A person’s experience across stages, and where it hurts.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/journey-map.png" width="1374" height="566" alt="The Customer journey template, as drawn"></figure>
:::

`toucan new NAME --template journey-map`

### Responsibility chart

Who is responsible, accountable, consulted and informed.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/responsibility.png" width="946" height="596" alt="The Responsibility chart template, as drawn"></figure>
:::

`toucan new NAME --template responsibility`

### Retrospective

Looking back on a stretch of work: what to keep, what to change, what to try.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/retro.png" width="984" height="474" alt="The Retrospective template, as drawn"></figure>
:::

`toucan new NAME --template retro`

### Empathy map

What someone says, thinks, does and feels, to design from their side.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/empathy-map.png" width="1400" height="537" alt="The Empathy map template, as drawn"></figure>
:::

`toucan new NAME --template empathy-map`

### User story map

What people do, in order, and what each release lets them do.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/story-map.png" width="1106" height="448" alt="The User story map template, as drawn"></figure>
:::

`toucan new NAME --template story-map`

## Decisions

Weighing options and finding causes.

### 2x2 matrix

Sorting options along two dimensions.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/quadrant.png" width="1400" height="643" alt="The 2x2 matrix template, as drawn"></figure>
:::

`toucan new NAME --template quadrant`

### Comparison table

Weighing options against criteria.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/comparison.png" width="978" height="506" alt="The Comparison table template, as drawn"></figure>
:::

`toucan new NAME --template comparison`

### Fishbone diagram

Finding the causes behind a problem.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/fishbone.png" width="938" height="748" alt="The Fishbone diagram template, as drawn"></figure>
:::

`toucan new NAME --template fishbone`

### Pros and cons

One choice, weighed: what speaks for it, what against, and what you still need to know.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/pros-cons.png" width="984" height="474" alt="The Pros and cons template, as drawn"></figure>
:::

`toucan new NAME --template pros-cons`

### SWOT

Strengths, weaknesses, opportunities and threats: where you stand before a plan.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/swot.png" width="1400" height="484" alt="The SWOT template, as drawn"></figure>
:::

`toucan new NAME --template swot`

### Stakeholder map

Who has a stake, and how closely to involve them, by influence and interest.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/stakeholder-map.png" width="1400" height="484" alt="The Stakeholder map template, as drawn"></figure>
:::

`toucan new NAME --template stakeholder-map`

### Urgent and important

Sorting a to-do list: do now, schedule, delegate or drop.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/eisenhower.png" width="1400" height="484" alt="The Urgent and important template, as drawn"></figure>
:::

`toucan new NAME --template eisenhower`

### Five whys

Asking why until you reach a cause you can act on.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/five-whys.png" width="324" height="1244" alt="The Five whys template, as drawn"></figure>
:::

`toucan new NAME --template five-whys`

### Decision log

What was decided, why, instead of what, and when to look again.

::: html
<figure class="article-figure"><img loading="lazy" src="assets/gallery/decision-log.png" width="1216" height="498" alt="The Decision log template, as drawn"></figure>
:::

`toucan new NAME --template decision-log`
