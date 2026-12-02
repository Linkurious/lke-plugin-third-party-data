import {ServiceFacade} from '../serviceFacade';
import {IntegrationModelPublic} from '../../../shared/integration/IntegrationModel';
import {VendorSearchResponse, VendorResult} from '../../../shared/api/response';
import {Vendors} from '../../../shared/vendor/vendors.ts';
import {STRINGS} from '../../../shared/strings';

import {$elem} from './uiUtils';
import {BaseUI} from './baseUI';
import {UiFacade} from './uiFacade';

export class SearchResults extends BaseUI {
  constructor(ui: UiFacade) {
    super(ui);
  }

  async getContent(response: VendorSearchResponse, services: ServiceFacade): Promise<HTMLElement> {
    const vendor = Vendors.getVendorByKey(response.vendorKey);
    const integration = await services.config.getIntegrationPublic(response.integrationId);
    const description = $elem('p', {class: 'mb-3'});
    description.innerHTML = `Results from API <mark>${vendor.name}</mark> for node #${response.inputNodeId}:`;

    if (response.results.length === 0) {
      return $elem('p', {class: 'text-center my-3'}, STRINGS.ui.searchResults.noResults);
    }

    const neighbors = response.results.flatMap((r) => r.neighbors ?? []);
    const canImport = services.canImport(
      integration,
      neighbors.map((n) => n.nodeCategory),
      neighbors.map((n) => n.edgeType)
    );
    const selectedResults = new Set<VendorResult>();
    const selectionText = $elem('div', {class: 'mb-3'});
    const importButton = this.ui.button.create(
      STRINGS.ui.searchResults.importSelectionButton,
      {classes: ['mb-2', 'col-5']},
      async () => {
        await services.importSearchResults(
          integration,
          Array.from(selectedResults),
          response.inputNodeId
        );
      }
    );

    function updateSelection(): void {
      selectionText.innerText =
        selectedResults.size === 1
          ? STRINGS.ui.searchResults.matchedResultSelected(selectedResults.size)
          : STRINGS.ui.searchResults.matchedResultsSelected(selectedResults.size);
      importButton.disabled = selectedResults.size === 0;
    }
    updateSelection();

    const results = response.results.map((result, index) => {
      return $elem('div', {class: 'row mb-3'}, [
        $elem(
          'div',
          {class: 'col-1'},
          canImport
            ? [
                this.ui.checkbox.create(
                  STRINGS.ui.searchResults.resultNumber(index),
                  {hideLabel: true},
                  (checked) => {
                    if (checked) {
                      selectedResults.add(result);
                    } else if (selectedResults.has(result)) {
                      selectedResults.delete(result);
                    }
                    updateSelection();
                  }
                )
              ]
            : []
        ),
        $elem('div', {class: 'col-1'}, [$elem('em', {}, `#${index}`)]),
        $elem('div', {class: 'col-7'}, [
          this.getSearchResultProperties(integration, result, true),
          // result separator
          $elem('hr', {})
        ]),
        $elem('div', {class: 'col-3'}, [
          this.ui.button.create(
            STRINGS.ui.searchResults.detailsButton,
            {type: 'secondary', classes: ['float-end', 'mb-2']},
            async () => {
              const content = $elem('div', {class: 'my-1'}, [
                this.getSearchResultProperties(integration, result, false)
              ]);
              const footer = this.ui.button.create(STRINGS.ui.global.closeButton, {}, () =>
                this.ui.popIn.close()
              );
              await this.ui.popIn.showElement(STRINGS.ui.searchResults.detailsModalTitle, content, [
                footer
              ]);
            }
          ),
          ...(canImport
            ? [
                this.ui.button.create(
                  STRINGS.ui.searchResults.importButton,
                  {classes: ['float-end', 'mb-2']},
                  async () => {
                    await services.importSearchResults(integration, [result], response.inputNodeId);
                  }
                )
              ]
            : [])
        ])
      ]);
    });

    const readOnlyNotice = canImport
      ? []
      : [
          $elem(
            'div',
            {class: 'alert alert-warning', role: 'alert'},
            STRINGS.ui.searchResults.readOnly
          )
        ];
    const globalButtons = canImport
      ? [
          selectionText,
          $elem('div', {class: 'row mb-3'}, [
            importButton,
            this.ui.button.create(
              STRINGS.ui.searchResults.cancelButton,
              {type: 'secondary', classes: ['mb-2', 'col-5']},
              async () => {
                services.closePlugin();
              }
            )
          ])
        ]
      : [];

    return $elem('div', {}, [...readOnlyNotice, description, ...results, ...globalButtons]);
  }

  private getSearchResultProperties(
    integration: IntegrationModelPublic,
    result: VendorResult,
    filterSelection: boolean
  ): HTMLElement {
    /*
     * Properties to display: either just the selected field for the search results list, or
     * all of them, for te details view.
     */
    const propertyKeys = filterSelection
      ? integration.searchResponseFieldSelection
      : Vendors.getVendorByKey(integration.vendorKey).searchResponseFields.map((f) => f.key);

    return $elem(
      'div',
      {class: 'mb-3'},
      propertyKeys
        .filter((key) => key in result.properties)
        .map((key) => ({key: key, value: result.properties[key]}))
        .map((entry, index) =>
          $elem('div', {class: 'row'}, [
            // result property key
            $elem(
              'div',
              {
                class: 'col-4 text-break font-monospace' + (index % 2 === 0 ? ' text-bg-light' : '')
              },
              entry.key
            ),
            // result property value
            $elem(
              'div',
              {class: 'col-8 text-break' + (index % 2 === 0 ? ' text-bg-light' : '')},
              typeof entry.value === 'string'
                ? entry.value.split('\n\n').map((line) => $elem('div', {}, line))
                : String(entry.value)
            )
          ])
        )
    );
  }
}
