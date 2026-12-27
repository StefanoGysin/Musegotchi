# Personagem animado no lugar do rosto do Muse. Sem CONFIG_PERSONAGEM registra vazio, e as outras placas não mudam.
# Depende do muse pelo estado da conversa, pela tela e pelo LVGL, que ele expõe. O muse depende daqui pelo cabeçalho.
set(srcs)
if(CONFIG_PERSONAGEM)
    list(APPEND srcs "personagem.c" "personagem_cabo.c" "personagem_envio.c" "personagem_formato.c" "personagem_guarda.c" "personagem_lista.c" "personagem_tamanho.c")
    if(CONFIG_PERSONAGEM_MEDIR)
        list(APPEND srcs "personagem_medida.c")
    endif()
    if(NOT CONFIG_MUSE_UI_LANG_PT_BR)
        # As letras com acento dos nomes. Com a interface em português, o muse já as traz.
        list(APPEND srcs "../muse/fonts/muse_font_pt_20.c")
    endif()
endif()

idf_component_register(
    SRCS ${srcs}
    INCLUDE_DIRS "."
    PRIV_REQUIRES muse esp_app_format esp_timer esp_partition spi_flash nvs_flash heap mbedtls
)
