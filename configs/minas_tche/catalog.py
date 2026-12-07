"""Catálogo oficial mockado da Minas Tchê e mapa de imagens em visualização única/cache Meta."""

from __future__ import annotations

from rov_core.config import (
    CatalogBeverage,
    CatalogConfig,
    CatalogItem,
    CatalogModifier,
    MediaAsset,
)


def create_minas_tche_catalog() -> CatalogConfig:
    media_assets: dict[str, MediaAsset] = {
        "catalog_highlight": MediaAsset(
            asset_key="catalog_highlight",
            title="Cardápio Oficial Pizza Grande — Minas Tchê [PREENCHER]",
            image_url="https://cdn.minastche.local/catalogo/cardapio-retirada.jpg",
            meta_media_id="meta_media_catalog_highlight_01",
            view_once=True,
            caption="Cardápio Minas Tchê (Retirada no balcão • Stone na retirada)",
        ),
        "img_calabresa": MediaAsset(
            asset_key="img_calabresa",
            title="Pizza Grande Calabresa — Minas Tchê [PREENCHER]",
            image_url="https://cdn.minastche.local/catalogo/pizza-calabresa.jpg",
            meta_media_id="meta_media_pizza_calabresa_01",
            view_once=True,
            caption="Pizza Grande de Calabresa assada no forno — Retirada no balcão",
        ),
        "img_frango_catupiry": MediaAsset(
            asset_key="img_frango_catupiry",
            title="Pizza Grande Frango com Catupiry — Minas Tchê [PREENCHER]",
            image_url="https://cdn.minastche.local/catalogo/pizza-frango-catupiry.jpg",
            meta_media_id="meta_media_pizza_frango_01",
            view_once=True,
            caption="Pizza Grande Frango com Catupiry — Retirada no balcão",
        ),
        "img_minas_tche": MediaAsset(
            asset_key="img_minas_tche",
            title="Pizza Grande Moda Minas Tchê — Minas Tchê [PREENCHER]",
            image_url="https://cdn.minastche.local/catalogo/pizza-moda-minas-tche.jpg",
            meta_media_id="meta_media_pizza_minas_tche_01",
            view_once=True,
            caption="Especial Moda Minas Tchê — Retirada no balcão",
        ),
        "img_picanha": MediaAsset(
            asset_key="img_picanha",
            title="Pizza Grande Picanha na Brasa — Minas Tchê [PREENCHER]",
            image_url="https://cdn.minastche.local/catalogo/pizza-picanha.jpg",
            meta_media_id="meta_media_pizza_picanha_01",
            view_once=True,
            caption="Pizza Grande Picanha na Brasa — Retirada no balcão",
        ),
        "img_doces": MediaAsset(
            asset_key="img_doces",
            title="Pizzas Doces — Minas Tchê [PREENCHER]",
            image_url="https://cdn.minastche.local/catalogo/pizza-chocolate-morango.jpg",
            meta_media_id="meta_media_pizza_doces_01",
            view_once=True,
            caption="Pizzas Doces para retirada no balcão — Minas Tchê",
        ),
    }

    items: list[CatalogItem] = [
        CatalogItem(
            id="pizza_mussarela",
            name="Mussarela",
            category="TRADICIONAL",
            price_brl=68.0,
            description="Molho de tomate artesanal, mussarela selecionada e orégano ([PREENCHER: descrição real])",
            aliases=["mussarela", "mucarela", "queijo", "mussarela tradicional"],
            media_asset_key="catalog_highlight",
        ),
        CatalogItem(
            id="pizza_calabresa",
            name="Calabresa",
            category="TRADICIONAL",
            price_brl=70.0,
            description="Molho de tomate, mussarela, calabresa fatiada e cebola ([PREENCHER: descrição real])",
            aliases=["calabresa", "calabreza", "calabresa acebolada"],
            media_asset_key="img_calabresa",
        ),
        CatalogItem(
            id="pizza_marguerita",
            name="Marguerita",
            category="TRADICIONAL",
            price_brl=70.0,
            description="Mussarela, tomate em rodelas, manjericão fresco e parmesão ([PREENCHER: descrição real])",
            aliases=["marguerita", "margherita", "margerita"],
            media_asset_key="catalog_highlight",
        ),
        CatalogItem(
            id="pizza_portuguesa",
            name="Portuguesa",
            category="TRADICIONAL",
            price_brl=74.0,
            description="Presunto, mussarela, ovo, cebola, pimentão e azeitonas ([PREENCHER: descrição real])",
            aliases=["portuguesa", "portuga"],
            media_asset_key="catalog_highlight",
        ),
        CatalogItem(
            id="pizza_frango_catupiry",
            name="Frango com Catupiry",
            category="TRADICIONAL",
            price_brl=76.0,
            description="Frango desfiado temperado com cobertura de Catupiry ([PREENCHER: descrição real])",
            aliases=["frango com catupiry", "frango catupiry", "frango e catupiry", "frango"],
            media_asset_key="img_frango_catupiry",
        ),
        CatalogItem(
            id="pizza_bacon_milho",
            name="Bacon com Milho",
            category="TRADICIONAL",
            price_brl=76.0,
            description="Mussarela, bacon crocante e milho verde ([PREENCHER: descrição real])",
            aliases=["bacon com milho", "bacon e milho", "bacon"],
            media_asset_key="catalog_highlight",
        ),
        CatalogItem(
            id="pizza_quatro_queijos",
            name="Quatro Queijos",
            category="ESPECIAL",
            price_brl=80.0,
            description="Mussarela, provolone, parmesão e catupiry ([PREENCHER: descrição real])",
            aliases=["quatro queijos", "4 queijos"],
            media_asset_key="catalog_highlight",
        ),
        CatalogItem(
            id="pizza_pepperoni",
            name="Pepperoni",
            category="ESPECIAL",
            price_brl=82.0,
            description="Mussarela especial e fatias de pepperoni ([PREENCHER: descrição real])",
            aliases=["pepperoni", "peperoni"],
            media_asset_key="catalog_highlight",
        ),
        CatalogItem(
            id="pizza_minas_tche",
            name="Moda Minas Tchê",
            category="ESPECIAL",
            price_brl=84.0,
            description="Especial da casa unindo toque mineiro e gaúcho ([PREENCHER: receita real da casa])",
            aliases=["moda minas tche", "minas tche", "moda da casa"],
            media_asset_key="img_minas_tche",
        ),
        CatalogItem(
            id="pizza_costela",
            name="Costela Desfiada",
            category="ESPECIAL",
            price_brl=88.0,
            description="Costela bovina assada e desfiada com mussarela ([PREENCHER: descrição real])",
            aliases=["costela", "costela desfiada", "gaucha", "costela gaucha"],
            media_asset_key="img_minas_tche",
        ),
        CatalogItem(
            id="pizza_picanha",
            name="Picanha na Brasa",
            category="ESPECIAL",
            price_brl=92.0,
            description="Tiras de picanha, mussarela e alho dourado ([PREENCHER: descrição real])",
            aliases=["picanha", "picanha na brasa"],
            media_asset_key="img_picanha",
        ),
        CatalogItem(
            id="pizza_chocolate_morango",
            name="Chocolate com Morango",
            category="DOCE",
            price_brl=74.0,
            description="Creme de chocolate ao leite com morangos frescos ([PREENCHER: descrição real])",
            aliases=["chocolate com morango", "chocolate morango", "chocolate"],
            media_asset_key="img_doces",
        ),
        CatalogItem(
            id="pizza_romeu_julieta",
            name="Romeu e Julieta",
            category="DOCE",
            price_brl=72.0,
            description="Mussarela cremosa com goiabada derretida ([PREENCHER: descrição real])",
            aliases=["romeu e julieta", "goiabada com queijo"],
            media_asset_key="img_doces",
        ),
    ]

    modifiers: list[CatalogModifier] = [
        CatalogModifier("crust_catupiry", "Borda de Catupiry", "CRUST", 14.0, ["borda de catupiry", "borda catupiry", "catupiry na borda"]),
        CatalogModifier("crust_cheddar", "Borda de Cheddar", "CRUST", 14.0, ["borda de cheddar", "borda cheddar", "cheddar na borda"]),
        CatalogModifier("crust_cream_cheese", "Borda de Cream Cheese", "CRUST", 16.0, ["borda de cream cheese", "borda cream cheese"]),
        CatalogModifier("crust_chocolate", "Borda de Chocolate", "CRUST", 15.0, ["borda de chocolate", "borda chocolate"]),
        CatalogModifier("addon_bacon", "Bacon Extra", "ADDON", 10.0, ["bacon extra", "adicional de bacon", "adicional bacon", "com extra de bacon"]),
        CatalogModifier("addon_catupiry", "Catupiry Extra", "ADDON", 10.0, ["catupiry extra", "adicional de catupiry", "adicional catupiry"]),
        CatalogModifier("addon_cheddar", "Cheddar Extra", "ADDON", 10.0, ["cheddar extra", "adicional de cheddar", "adicional cheddar"]),
        CatalogModifier("addon_mussarela", "Mussarela Extra", "ADDON", 12.0, ["mussarela extra", "queijo extra", "adicional de mussarela", "adicional de queijo"]),
    ]

    beverages: list[CatalogBeverage] = [
        CatalogBeverage("bev_coca_2l", "Coca-Cola 2L", "2 Litros", 15.0, ["coca 2l", "coca cola 2l", "coca-cola 2l", "coca 2 litros", "coca cola 2 litros"]),
        CatalogBeverage("bev_coca_zero_2l", "Coca-Cola Zero 2L", "2 Litros", 15.0, ["coca zero 2l", "coca cola zero 2l", "coca-cola zero 2l", "coca zero 2 litros"]),
        CatalogBeverage("bev_guarana_2l", "Guaraná Antarctica 2L", "2 Litros", 13.0, ["guarana 2l", "guarana antarctica 2l", "guarana 2 litros"]),
        CatalogBeverage("bev_coca_lata", "Coca-Cola Lata 350ml", "350ml", 7.0, ["coca lata", "coca cola lata", "coca-cola lata", "coca 350ml"]),
        CatalogBeverage("bev_guarana_lata", "Guaraná Lata 350ml", "350ml", 6.5, ["guarana lata", "guarana 350ml"]),
        CatalogBeverage("bev_agua_500ml", "Água Mineral 500ml", "500ml", 5.0, ["agua", "agua mineral", "agua 500ml", "agua sem gas"]),
    ]

    return CatalogConfig(
        size_label="Grande",
        slices_label="8 fatias",
        half_and_half_pricing_rule="HIGHEST_FLAVOR",
        items=items,
        modifiers=modifiers,
        beverages=beverages,
        media_assets=media_assets,
    )


def calculate_half_and_half_price(
    item_a: CatalogItem,
    item_b: CatalogItem,
    rule: str,
) -> float:
    if rule == "AVERAGE_FLAVOR":
        return round((item_a.price_brl + item_b.price_brl) / 2.0, 2)
    return round(max(item_a.price_brl, item_b.price_brl), 2)
