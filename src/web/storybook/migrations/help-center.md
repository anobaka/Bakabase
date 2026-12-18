# Help Center · [#1788](https://github.com/anobaka/Bakabase/issues/1788)

Compare the dashboard help button at `ca1827b8a` with the updated dialog. Use the same empty test server, standard density and 100% zoom. Capture 1440 × 900 and 390 × 844 in both themes. Include Chinese and English. Check wrapping at 320 px and the two-pane layout at 870 px.

| Surface | What to keep | Verification |
| --- | --- | --- |
| Entry and exit | The shared application Modal retains the startup queue, first-run footer, dismissal policy, app theme and local overlay host. The question-mark tooltip remains on the existing adapter. | Reopen from navigation and a new browser profile. Follow a resource action and close without navigating. Test announcement ordering separately. |
| Directory | Next Input and Buttons. Keep overview and concept targets distinct. A disclosure can show a different topic's concepts while the article stays open. | Search by title, concept and full FAQ wording. Clear an empty result. Check Enter during composition, Esc, focus and restoring the article on narrow screens. |
| Articles | Localized text, diagrams and examples remain bundled. Next Tabs host six multi-section topics. Steps, callouts and tables wrap to the reading width. | Visit every overview, concept, FAQ and tab in both languages. Compare the original and updated 67 reading states. Check the directory examples, device diagrams and comparison tables on phones. |
| Editing and navigation | A page link goes through the current host's navigation callback. The trigger filter uses Next Select with a local provider for root-mounted editors. The shared loading spinner remains. | Open Help from the mark editor, land on folder examples, switch to workflow triggers, select a mode, close Help and return to the editor. Test retry and trigger counts. |
| Notices and devices | Next buttons and status chips retain read state, permissions, device selection and the existing remote-access checks. | Replay mark-read and read-only scenarios, local and remote actions, setup, conflict guidance and data sync. Permission and device combinations use test fixtures. |
| Official handbook | ExternalLink uses the client mode. The fixed bilingual routes in `guideLinks.ts` carry no user query or resource paths. | Check chapter anchors and walkthrough slides in both languages. Open a walkthrough in another browser tab and keep the current help article visible. Check OS browser dispatch with the existing mocked GUI tests. |

Browser checks use Chromium and a disposable installation. Native browser launching and interactions with real paired devices are outside this review. Publish the accompanying handbook before releasing the application links.
