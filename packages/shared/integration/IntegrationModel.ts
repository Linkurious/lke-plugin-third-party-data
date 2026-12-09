export interface IntegrationModelPublic {
  id: string;
  vendorKey: string;
  sourceKey: string;
  inputNodeCategory: string;
  inputNeighborNodeFilters: NeighborNodeFilter[];
  searchQueryFieldMapping: FieldMapping[];
  searchResponseFieldSelection: string[];
  outputNodeCategory: string;
  outputEdgeType: string;
  outputNodeFieldMapping: FieldMapping[];
}

export interface IntegrationModelUser extends IntegrationModelPublic {
  canImportResults: boolean;
}

export interface IntegrationModel extends IntegrationModelPublic {
  adminSettings: Record<string, string | boolean | undefined>;
}

export type FieldMappingType = 'constant' | 'property' | 'neighborProperty';
export type ConstantFieldTypeName = 'number' | 'string' | 'boolean';

interface BaseQueryFieldMapping<T extends FieldMappingType> {
  outputPropertyKey: string;
  type: T;
}

interface BaseConstantFieldMapping<
  T extends ConstantFieldTypeName
> extends BaseQueryFieldMapping<'constant'> {
  valueType: T;
  value: string | number | boolean;
}

interface ConstantStringFieldMapping extends BaseConstantFieldMapping<'string'> {
  value: string;
}

interface ConstantNumberFieldMapping extends BaseConstantFieldMapping<'number'> {
  value: number;
}

interface ConstantBooleanFieldMapping extends BaseConstantFieldMapping<'boolean'> {
  value: boolean;
}

export type ConstantFieldMapping =
  ConstantStringFieldMapping | ConstantNumberFieldMapping | ConstantBooleanFieldMapping;

export interface PropertyFieldMapping extends BaseQueryFieldMapping<'property'> {
  inputPropertyKey: string;
}

export type NeighborNodeFilter = {
  edgeType?: string; // undefined means "any edge"
  nodeCategory: string;
};

export interface NeighborPropertyFieldMapping extends BaseQueryFieldMapping<'neighborProperty'> {
  inputNodeCategory: string;
  inputPropertyKey: string;
  where?: {
    kind: 'node' | 'edge';
    propertyKey: string;
    propertyValue: string;
  };
}

export type FieldMapping =
  ConstantFieldMapping | PropertyFieldMapping | NeighborPropertyFieldMapping;
