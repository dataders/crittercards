extends Control

const ATTACK = preload("res://card-art/hud/attack.svg")
const BLOCK = preload("res://card-art/hud/block.svg")
const BUFF = preload("res://card-art/hud/buff.svg")
const HEAL = preload("res://card-art/hud/heal.svg")
const POTION = preload("res://card-art/hud/potion.svg")

var kind := ""

func _draw() -> void:
	var icon: Texture2D
	match kind:
		"attack", "frailAttack", "teamAttack", "openingSurge", "crownCurse", "eclipse":
			icon = ATTACK
		"guard", "shadowWard":
			icon = BLOCK
		"rally":
			icon = BUFF
		"mendRivals":
			icon = HEAL
	var side := minf(size.x, size.y)
	if icon:
		draw_texture_rect(icon, Rect2((size - Vector2.ONE * side) / 2, Vector2.ONE * side), false)
	else:
		draw_circle(size / 2, side * 0.19, Color("#f5ce83"))
